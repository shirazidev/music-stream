import { Injectable, Logger } from '@nestjs/common';
import { Track } from '../../domain';
import { TrackRepository } from '../storage/track.repository';
import { ShuffleService } from './shuffle.service';

/**
 * Owns the ordered queue of tracks to be played.
 *
 * Responsibilities:
 *  - Building and maintaining a shuffled playlist
 *  - Advancing to the next track on demand
 *  - Exposing current track without any timing or scheduling logic
 *
 * This service is intentionally stateless with respect to time —
 * all scheduling belongs to PlaybackEngine.
 */
@Injectable()
export class PlaylistService {
  private readonly logger = new Logger(PlaylistService.name);

  private queue: Track[] = [];
  private currentIndex = 0;
  private currentTrack: Track | null = null;
  private previousTrack: Track | null = null;
  private lastPlayedKey: string | null = null;

  constructor(
    private readonly trackRepository: TrackRepository,
    private readonly shuffleService: ShuffleService,
  ) {}

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Returns the currently active track.
   * Auto-starts playback if no track is loaded yet.
   */
  getCurrentTrack(): Track | null {
    if (!this.currentTrack) {
      this.advance();
    }
    return this.currentTrack;
  }

  /**
   * Advances to the next track in the queue.
   * Rebuilds the queue when exhausted.
   * Returns null when no tracks are available.
   */
  getNextTrack(): Track | null {
    return this.advance();
  }

  getPreviousTrack(): Track | null {
    return this.previousTrack;
  }

  getUpcomingTrack(): Track | null {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) {
      return null;
    }

    return this.queue[this.currentIndex] ?? null;
  }

  // ─── Internal ──────────────────────────────────────────────────────────────

  private advance(): Track | null {
    const allTracks = this.trackRepository.getAll();

    if (allTracks.length === 0) {
      this.logger.warn('No tracks available in repository');
      this.currentTrack = null;
      return null;
    }

    if (this.queue.length === 0 || this.currentIndex >= this.queue.length) {
      this.rebuildQueue(allTracks);
    }

    if (this.queue.length === 0) return null;

    const track = this.queue[this.currentIndex++];
    this.previousTrack = this.currentTrack;
    this.currentTrack = track;
    this.lastPlayedKey = track.key;

    this.logger.log(`Queue → "${track.name}" (${this.currentIndex}/${this.queue.length})`);
    return track;
  }

  private rebuildQueue(tracks: Track[]): void {
    this.queue = this.shuffleService.shuffle(tracks, this.lastPlayedKey);
    this.currentIndex = 0;
    this.logger.debug(`Playlist queue rebuilt: ${this.queue.length} tracks`);
  }
}
