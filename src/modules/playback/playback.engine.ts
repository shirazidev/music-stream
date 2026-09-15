import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../../common/config/app-config.service.js';
import { PlaybackState, Track } from '../../domain/index.js';
import { TrackRepository } from '../storage/track.repository.js';
import { PlaylistService } from '../playlist/playlist.service.js';

interface PlaybackEngineState {
  currentTrack: Track | null;
  trackStartedAt: Date | null;
  advanceTimer: ReturnType<typeof setTimeout> | null;
  /** Epoch ms when the next track takes over (earlier than the end when mixing) */
  advanceAtMs: number | null;
  mixOutMs: number;
}

@Injectable()
export class PlaybackEngine implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaybackEngine.name);
  private states = new Map<string, PlaybackEngineState>();

  constructor(
    private readonly trackRepository: TrackRepository,
    private readonly playlist: PlaylistService,
    private readonly config: AppConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Lazily initialize playings
  }

  onModuleDestroy(): void {
    for (const [key, state] of this.states) {
      if (state.advanceTimer) clearTimeout(state.advanceTimer);
    }
  }

  private getState(playlistId: string): PlaybackEngineState {
    let state = this.states.get(playlistId);
    if (!state) {
      state = {
        currentTrack: null,
        trackStartedAt: null,
        advanceTimer: null,
        advanceAtMs: null,
        mixOutMs: 0,
      };
      this.states.set(playlistId, state);
    }
    return state;
  }

  async getPlaybackState(playlistId: string): Promise<PlaybackState> {
    const state = this.getState(playlistId);
    if (!state.currentTrack) {
      await this.start(playlistId);
    }

    const elapsedMs = state.trackStartedAt
      ? Math.max(0, Date.now() - state.trackStartedAt.getTime())
      : 0;

    const durationMs = state.currentTrack
      ? await this.trackRepository.resolveDurationMs(state.currentTrack)
      : null;

    const nextTrack = this.playlist.getUpcomingTrack(playlistId);
    if (nextTrack) {
      void this.trackRepository.ensureMetadata(nextTrack);
    }

    return {
      currentTrack: state.currentTrack,
      previousTrack: this.playlist.getPreviousTrack(playlistId),
      nextTrack,
      trackStartedAt: state.trackStartedAt ?? new Date(),
      elapsedMs,
      durationMs,
      progress: durationMs ? Math.min(elapsedMs / durationMs, 1) : null,
      mixOutMs: state.mixOutMs,
      nextTrackInMs: state.advanceAtMs
        ? Math.max(0, state.advanceAtMs - Date.now())
        : null,
    };
  }

  async skipToNext(playlistId: string): Promise<PlaybackState> {
    await this.advance(playlistId);
    return this.getPlaybackState(playlistId);
  }

  private async start(playlistId: string): Promise<void> {
    const state = this.getState(playlistId);
    if (state.currentTrack) return;
    await this.advance(playlistId);
  }

  private async advance(playlistId: string): Promise<void> {
    const state = this.getState(playlistId);
    if (state.advanceTimer) {
      clearTimeout(state.advanceTimer);
      state.advanceTimer = null;
    }

    const track = this.playlist.getNextTrack(playlistId);

    if (!track) {
      this.logger.warn(
        `No tracks available for playlist [${playlistId}] — playback halted`,
      );
      state.currentTrack = null;
      state.trackStartedAt = null;
      state.advanceAtMs = null;
      state.mixOutMs = 0;
      return;
    }

    state.currentTrack = track;
    state.trackStartedAt = new Date();
    state.advanceAtMs = null;
    state.mixOutMs = 0;
    const startedAtMs = state.trackStartedAt.getTime();

    const [durationMs] = await Promise.all([
      this.trackRepository.resolveDurationMs(track),
      this.trackRepository.ensureMetadata(track),
    ]);

    // The track may have been replaced while we were resolving
    if (state.currentTrack !== track || durationMs <= 0) return;

    // Hand over to the next track early so the two overlap and clients can mix
    state.mixOutMs = this.getMixOutMs(durationMs);
    state.advanceAtMs = startedAtMs + durationMs - state.mixOutMs;
    state.advanceTimer = setTimeout(
      () => {
        this.advance(playlistId).catch((err) =>
          this.logger.error(`[${playlistId}] Auto-advance failed`, err),
        );
      },
      Math.max(0, state.advanceAtMs - Date.now()),
    );
  }

  /** Skip mixing on very short tracks so they aren't mostly crossfade. */
  private getMixOutMs(durationMs: number): number {
    const crossfadeMs = this.config.crossfadeMs;
    return durationMs >= crossfadeMs * 5 ? crossfadeMs : 0;
  }
}
