import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { S3Service, S3Track } from './s3.service';

interface PlaybackState {
  currentTrack: S3Track | null;
  trackStartedAt: Date;
  elapsedMs: number;
  durationMs: number | null;
  progress: number | null;
}

@Injectable()
export class PlaylistService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaylistService.name);
  private shuffledPlaylist: S3Track[] = [];
  private currentIndex = 0;
  private currentTrack: S3Track | null = null;
  private lastPlayedKey: string | null = null;

  private trackStartedAt: Date | null = null;
  private trackTimer: NodeJS.Timeout | null = null;

  private readonly assumedBitrateKbps = 128;
  private readonly checkIntervalMs = 2000; // fallback safety check loop

  constructor(private readonly s3Service: S3Service) {}

  /** Lifecycle */
  async onModuleInit(): Promise<void> {
    await this.s3Service.refreshTrackList();
    await this.ensurePlaybackStarted();
  }

  onModuleDestroy(): void {
    if (this.trackTimer) clearTimeout(this.trackTimer);
  }

  /** ========== Core Helpers ========== */

  private shuffle(tracks: S3Track[]): S3Track[] {
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  private rebuildPlaylist(): void {
    const tracks = this.s3Service.getTracks();

    if (tracks.length === 0) {
      this.logger.warn('Playlist rebuild attempted but no tracks found');
      this.shuffledPlaylist = [];
      return;
    }

    this.shuffledPlaylist = this.shuffle(tracks);
    this.currentIndex = 0;

    if (
      this.lastPlayedKey &&
      this.shuffledPlaylist.length > 1 &&
      this.shuffledPlaylist[0].key === this.lastPlayedKey
    ) {
      const swapIdx = 1 + Math.floor(Math.random() * (this.shuffledPlaylist.length - 1));
      [this.shuffledPlaylist[0], this.shuffledPlaylist[swapIdx]] = [
        this.shuffledPlaylist[swapIdx],
        this.shuffledPlaylist[0],
      ];
    }

    this.logger.log(`Playlist rebuilt with ${this.shuffledPlaylist.length} tracks.`);
  }

  private async getEstimatedDurationMs(track: S3Track): Promise<number> {
    if (track.metadata?.durationMs && track.metadata.durationMs > 0) {
      return track.metadata.durationMs;
    }

    const duration = await this.s3Service.ensureTrackDuration(track);
    if (duration && duration > 0) {
      return duration;
    }

    const bytesPerSecond = (this.assumedBitrateKbps * 1000) / 8;
    return Math.max(1000, Math.round((track.size / bytesPerSecond) * 1000));
  }

  /** ========== Scheduler Logic (drift-free) ========== */

  /** Schedules next track once duration confirmed */
  private async scheduleNextTrack(track: S3Track): Promise<void> {
    if (this.trackTimer) {
      clearTimeout(this.trackTimer);
      this.trackTimer = null;
    }

    const durationMs = await this.getEstimatedDurationMs(track);
    this.logger.debug(`Track "${track.name}" duration = ${durationMs}ms`);

    const startedAt = this.trackStartedAt?.getTime() ?? Date.now();
    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(durationMs - elapsed, 0);

    // Accurate timeout scheduling
    this.trackTimer = setTimeout(async () => {
      await this.advanceToNextTrack(); // run async but not awaited here
    }, remaining);

    // Fallback drift correction: periodically verify elapsed time
    setTimeout(() => this.syncTrackTime().catch(), this.checkIntervalMs);
  }

  /** Transition logic between tracks */
  private async advanceToNextTrack(): Promise<S3Track | null> {
    const tracks = this.s3Service.getTracks();

    if (tracks.length === 0) {
      this.logger.warn('No tracks available to advance');
      this.currentTrack = null;
      this.trackStartedAt = null;
      return null;
    }

    if (this.shuffledPlaylist.length === 0 || this.currentIndex >= this.shuffledPlaylist.length) {
      this.rebuildPlaylist();
    }

    if (this.shuffledPlaylist.length === 0) {
      return null;
    }

    const track = this.shuffledPlaylist[this.currentIndex++];
    this.currentTrack = track;
    this.lastPlayedKey = track.key;
    this.trackStartedAt = new Date();

    await this.scheduleNextTrack(track);

    this.logger.log(`Now playing: ${track.name}`);
    return track;
  }

  /** ========== Public API ========== */

  async ensurePlaybackStarted(): Promise<void> {
    if (this.currentTrack) return;
    await this.advanceToNextTrack();
  }

  async getNextTrack(): Promise<S3Track | null> {
    return this.advanceToNextTrack();
  }

  async getCurrentTrack(): Promise<S3Track | null> {
    await this.ensurePlaybackStarted();
    return this.currentTrack;
  }

  async getPlaybackState(): Promise<PlaybackState> {
    await this.ensurePlaybackStarted();

    const elapsedMs = this.trackStartedAt ? Math.max(0, Date.now() - this.trackStartedAt.getTime()) : 0;
    const durationMs = this.currentTrack ? await this.getEstimatedDurationMs(this.currentTrack) : null;

    return {
      currentTrack: this.currentTrack,
      trackStartedAt: this.trackStartedAt ?? new Date(),
      elapsedMs,
      durationMs,
      progress: durationMs ? Math.min(elapsedMs / durationMs, 1) : null,
    };
  }

  /** Periodically ensure track hasn’t expired */
  async syncTrackTime(): Promise<void> {
    if (!this.currentTrack || !this.trackStartedAt) {
      await this.ensurePlaybackStarted();
      return;
    }

    const elapsedMs = Date.now() - this.trackStartedAt.getTime();
    const durationMs = await this.getEstimatedDurationMs(this.currentTrack);

    if (elapsedMs >= durationMs) {
      this.logger.verbose(
        `Track "${this.currentTrack.name}" ended (${elapsedMs} ≥ ${durationMs}) → advancing...`
      );
      await this.advanceToNextTrack();
    } else {
      // re‑schedule another check if still playing
      setTimeout(() => this.syncTrackTime().catch(), this.checkIntervalMs);
    }
  }

  /** Maps elapsedMs to byte offset for stream seeking */
  async getByteOffsetForElapsedMs(elapsedMs: number): Promise<number> {
    const track = await this.getCurrentTrack();
    if (!track) return 0;

    const durationMs = await this.getEstimatedDurationMs(track);
    if (durationMs <= 0) return 0;

    const ratio = Math.min(Math.max(elapsedMs / durationMs, 0), 0.999);
    return Math.floor(track.size * ratio);
  }
}
