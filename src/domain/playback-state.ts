import { Track } from './track.js';

export interface PlaybackState {
  currentTrack: Track | null;
  previousTrack: Track | null;
  nextTrack: Track | null;
  trackStartedAt: Date;
  elapsedMs: number;
  durationMs: number | null;
  progress: number | null;
  /** How long this track overlaps with the next one (0 = hard cut) */
  mixOutMs?: number;
  /** Time until the server switches to the next track */
  nextTrackInMs?: number | null;
}
