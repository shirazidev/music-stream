import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PlaybackState, Track } from '../../domain';
import { TrackRepository } from '../storage/track.repository';
import { PlaylistService } from '../playlist/playlist.service';

interface PlaybackEngineState {
  currentTrack: Track | null;
  trackStartedAt: Date | null;
  advanceTimer: ReturnType<typeof setTimeout> | null;
}

@Injectable()
export class PlaybackEngine implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaybackEngine.name);
  private states = new Map<string, PlaybackEngineState>();

  constructor(
    private readonly trackRepository: TrackRepository,
    private readonly playlist: PlaylistService,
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

    return {
      currentTrack: state.currentTrack,
      previousTrack: this.playlist.getPreviousTrack(playlistId),
      nextTrack: this.playlist.getUpcomingTrack(playlistId),
      trackStartedAt: state.trackStartedAt ?? new Date(),
      elapsedMs,
      durationMs,
      progress: durationMs ? Math.min(elapsedMs / durationMs, 1) : null,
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
      return;
    }

    state.currentTrack = track;
    state.trackStartedAt = new Date();

    const durationMs = await this.trackRepository.resolveDurationMs(track);
    if (durationMs > 0) {
      state.advanceTimer = setTimeout(() => {
        this.advance(playlistId).catch((err) =>
          this.logger.error(`[${playlistId}] Auto-advance failed`, err),
        );
      }, durationMs);
    }
  }
}
