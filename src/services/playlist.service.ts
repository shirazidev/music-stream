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
  private trackTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly assumedBitrateKbps = 128;

  constructor(private readonly s3Service: S3Service) {}

  async onModuleInit(): Promise<void> {
    await this.s3Service.refreshTrackList();
    this.ensurePlaybackStarted();
  }

  onModuleDestroy(): void {
    if (this.trackTimer) {
      clearTimeout(this.trackTimer);
      this.trackTimer = null;
    }
  }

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

    this.logger.log(`Rebuilding playlist from ${tracks.length} tracks`);

    this.shuffledPlaylist = this.shuffle(tracks);

    if (
      this.lastPlayedKey &&
      this.shuffledPlaylist.length > 1 &&
      this.shuffledPlaylist[0].key === this.lastPlayedKey
    ) {
      const swapIdx =
        1 + Math.floor(Math.random() * (this.shuffledPlaylist.length - 1));

      [this.shuffledPlaylist[0], this.shuffledPlaylist[swapIdx]] = [
        this.shuffledPlaylist[swapIdx],
        this.shuffledPlaylist[0],
      ];
    }

    this.currentIndex = 0;

    this.logger.debug(
      `Playlist ready. First track: ${this.shuffledPlaylist[0]?.name}`,
    );
  }

  private getEstimatedDurationMs(track: S3Track): number {
    if (track.metadata?.durationMs && track.metadata.durationMs > 0) {
      return track.metadata.durationMs;
    }

    this.logger.warn(`Duration missing for ${track.key}, using fallback estimation`);

    const bytesPerSecond = (this.assumedBitrateKbps * 1000) / 8;
    return Math.max(1000, Math.round((track.size / bytesPerSecond) * 1000));
  }

  private scheduleNextTrack(track: S3Track): void {
    if (this.trackTimer) {
      clearTimeout(this.trackTimer);
    }

    const durationMs = this.getEstimatedDurationMs(track);

    const startedAt = this.trackStartedAt?.getTime() ?? Date.now();
    const elapsed = Date.now() - startedAt;

    const remaining = Math.max(durationMs - elapsed, 0);

    this.trackTimer = setTimeout(() => {
      this.advanceToNextTrack();
    }, remaining);
  }

  private advanceToNextTrack(): S3Track | null {
    const tracks = this.s3Service.getTracks();

    if (tracks.length === 0) {
      this.logger.warn('No tracks available');

      this.currentTrack = null;
      this.trackStartedAt = null;

      return null;
    }

    if (
      this.shuffledPlaylist.length === 0 ||
      this.currentIndex >= this.shuffledPlaylist.length
    ) {
      this.rebuildPlaylist();
    }

    if (this.shuffledPlaylist.length === 0) {
      this.currentTrack = null;
      this.trackStartedAt = null;
      return null;
    }

    const track = this.shuffledPlaylist[this.currentIndex];

    this.currentIndex++;

    this.currentTrack = track;
    this.lastPlayedKey = track.key;

    this.trackStartedAt = new Date();

    this.scheduleNextTrack(track);

    this.logger.log(`Now playing: ${track.name}`);

    return track;
  }

  ensurePlaybackStarted(): void {
    if (this.currentTrack) {
      return;
    }

    this.advanceToNextTrack();
  }

  getNextTrack(): S3Track | null {
    return this.advanceToNextTrack();
  }

  getCurrentTrack(): S3Track | null {
    this.ensurePlaybackStarted();
    return this.currentTrack;
  }

  getPlaybackState(): PlaybackState {
    this.ensurePlaybackStarted();

    const elapsedMs = this.trackStartedAt
      ? Math.max(0, Date.now() - this.trackStartedAt.getTime())
      : 0;

    const durationMs = this.currentTrack
      ? this.getEstimatedDurationMs(this.currentTrack)
      : null;

    return {
      currentTrack: this.currentTrack,
      trackStartedAt: this.trackStartedAt ?? new Date(),
      elapsedMs,
      durationMs,
      progress: durationMs ? Math.min(elapsedMs / durationMs, 1) : null,
    };
  }

  syncTrackTime(): void {
    if (!this.currentTrack || !this.trackStartedAt) {
      this.ensurePlaybackStarted();
      return;
    }

    const elapsedMs = Date.now() - this.trackStartedAt.getTime();
    const durationMs = this.getEstimatedDurationMs(this.currentTrack);

    if (elapsedMs >= durationMs) {
      this.logger.verbose(
        `Track "${this.currentTrack.name}" ended (${elapsedMs} ≥ ${durationMs}) → advancing...`,
      );

      this.advanceToNextTrack();
    }
  }

  getByteOffsetForElapsedMs(elapsedMs: number): number {
    const track = this.getCurrentTrack();

    if (!track) {
      return 0;
    }

    const durationMs = this.getEstimatedDurationMs(track);

    if (durationMs <= 0) {
      return 0;
    }

    const ratio = Math.min(Math.max(elapsedMs / durationMs, 0), 0.999);

    return Math.floor(track.size * ratio);
  }
}
