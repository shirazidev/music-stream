import { Track } from './track';

export interface PlaybackState {
  currentTrack: Track | null;
  trackStartedAt: Date;
  elapsedMs: number;
  durationMs: number | null;
  progress: number | null;
}
