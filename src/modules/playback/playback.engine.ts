import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PlaybackState, Track } from '../../domain';
import { TrackRepository } from '../storage/track.repository';
import { PlaylistService } from '../playlist/playlist.service';

/**
 * Drift-free playback engine that owns ALL timing state.
 *
 * Responsibilities:
 *  - Knowing which track is currently playing and when it started
 *  - Scheduling automatic track advancement via a drift-corrected timer
 *  - Exposing the current PlaybackState snapshot for HTTP responses
 *
 * Intentionally has NO knowledge of HTTP, streaming, or S3 internals.
 */
@Injectable()
export class PlaybackEngine implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaybackEngine.name);

  private currentTrack: Track | null = null;
  private trackStartedAt: Date | null = null;
  private advanceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly trackRepository: TrackRepository,
    private readonly playlist: PlaylistService,
  ) {}

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  async onModuleInit(): Promise<void> {
    await this.start();
  }

  onModuleDestroy(): void {
    this.clearTimer();
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Returns a point-in-time snapshot of playback state.
   * Triggers auto-start when the engine has not yet played anything.
   */
  async getPlaybackState(): Promise<PlaybackState> {
    if (!this.currentTrack) {
      await this.start();
    }

    const elapsedMs = this.trackStartedAt
      ? Math.max(0, Date.now() - this.trackStartedAt.getTime())
      : 0;

    const durationMs = this.currentTrack
      ? await this.trackRepository.resolveDurationMs(this.currentTrack)
      : null;

    return {
      currentTrack: this.currentTrack,
      trackStartedAt: this.trackStartedAt ?? new Date(),
      elapsedMs,
      durationMs,
      progress: durationMs ? Math.min(elapsedMs / durationMs, 1) : null,
    };
  }

  /**
   * Manually skip to the next track (e.g. on stream error).
   * Returns the new PlaybackState.
   */
  async skipToNext(): Promise<PlaybackState> {
    await this.advance();
    return this.getPlaybackState();
  }

  // ─── Internal scheduling ───────────────────────────────────────────────────

  private async start(): Promise<void> {
    if (this.currentTrack) return;
    await this.advance();
  }

  private async advance(): Promise<void> {
    this.clearTimer();

    const track = this.playlist.getNextTrack();

    if (!track) {
      this.logger.warn('No tracks available — playback halted');
      this.currentTrack = null;
      this.trackStartedAt = null;
      return;
    }

    this.currentTrack = track;
    this.trackStartedAt = new Date();

    this.logger.log(`Now playing: "${track.name}"`);

    await this.scheduleNextAdvance(track);
  }

  /**
   * Schedules the next track advancement after the current track's duration.
   * Accounts for any elapsed time already spent (e.g. slow module init).
   */
  private async scheduleNextAdvance(track: Track): Promise<void> {
    const durationMs = await this.trackRepository.resolveDurationMs(track);

    const startedAt = this.trackStartedAt?.getTime() ?? Date.now();
    const alreadyElapsed = Date.now() - startedAt;
    const remaining = Math.max(durationMs - alreadyElapsed, 0);

    this.logger.debug(
      `"${track.name}" — duration: ${durationMs}ms, remaining: ${remaining}ms`,
    );

    this.advanceTimer = setTimeout(() => {
      this.advance().catch((err) =>
        this.logger.error('Error advancing track', err),
      );
    }, remaining);
  }

  private clearTimer(): void {
    if (this.advanceTimer) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
  }
}
