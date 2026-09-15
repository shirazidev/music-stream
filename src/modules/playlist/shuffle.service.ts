import { Injectable } from '@nestjs/common';
import { Track } from '../../domain/index.js';

/**
 * Pure stateless shuffle utility.
 * Fisher-Yates shuffle with last-track collision avoidance.
 */
@Injectable()
export class ShuffleService {
  /**
   * Returns a shuffled copy of `tracks`.
   * If `lastPlayedKey` is given and the playlist has more than one track,
   * the last-played track is guaranteed not to appear first.
   */
  shuffle(tracks: Track[], lastPlayedKey?: string | null): Track[] {
    if (tracks.length === 0) return [];

    const shuffled = this.fisherYates([...tracks]);

    if (
      lastPlayedKey &&
      shuffled.length > 1 &&
      shuffled[0].key === lastPlayedKey
    ) {
      const swapIdx = 1 + Math.floor(Math.random() * (shuffled.length - 1));
      [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
    }

    return shuffled;
  }

  private fisherYates<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}
