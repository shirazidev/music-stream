import { Injectable, Logger } from '@nestjs/common';
import { Track } from '../../domain/index.js';
import { TrackRepository } from '../storage/track.repository.js';
import { ShuffleService } from './shuffle.service.js';

interface PlaylistState {
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  previousTrack: Track | null;
  lastPlayedKey: string | null;
}

@Injectable()
export class PlaylistService {
  private readonly logger = new Logger(PlaylistService.name);
  private states = new Map<string, PlaylistState>();

  constructor(
    private readonly trackRepository: TrackRepository,
    private readonly shuffleService: ShuffleService,
  ) {}

  private getState(playlistId: string): PlaylistState {
    let state = this.states.get(playlistId);
    if (!state) {
      state = {
        queue: [],
        currentIndex: 0,
        currentTrack: null,
        previousTrack: null,
        lastPlayedKey: null,
      };
      this.states.set(playlistId, state);
    }
    return state;
  }

  getCurrentTrack(playlistId: string): Track | null {
    const state = this.getState(playlistId);
    if (!state.currentTrack) {
      this.advance(playlistId);
    }
    return state.currentTrack;
  }

  getNextTrack(playlistId: string): Track | null {
    return this.advance(playlistId);
  }

  getPreviousTrack(playlistId: string): Track | null {
    return this.getState(playlistId).previousTrack;
  }

  getUpcomingTrack(playlistId: string): Track | null {
    const state = this.getState(playlistId);
    if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) {
      return null;
    }
    return state.queue[state.currentIndex] ?? null;
  }

  private advance(playlistId: string): Track | null {
    const state = this.getState(playlistId);
    const allTracks = this.trackRepository.getByPlaylist(playlistId);

    if (allTracks.length === 0) {
      this.logger.warn(
        `No tracks available in repository for playlist [${playlistId}]`,
      );
      state.currentTrack = null;
      return null;
    }

    if (state.queue.length === 0 || state.currentIndex >= state.queue.length) {
      this.rebuildQueue(playlistId, allTracks);
    }

    if (state.queue.length === 0) return null;

    const track = state.queue[state.currentIndex++];
    state.previousTrack = state.currentTrack;
    state.currentTrack = track;
    state.lastPlayedKey = track.key;

    this.logger.log(
      `[${playlistId}] Queue → "${track.name}" (${state.currentIndex}/${state.queue.length})`,
    );
    return track;
  }

  private rebuildQueue(playlistId: string, tracks: Track[]): void {
    const state = this.getState(playlistId);
    state.queue = this.shuffleService.shuffle(tracks, state.lastPlayedKey);
    state.currentIndex = 0;
    this.logger.debug(
      `Playlist [${playlistId}] queue rebuilt: ${state.queue.length} tracks`,
    );
  }
}
