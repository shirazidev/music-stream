export interface TrackMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  durationMs: number | null;
}

export interface Track {
  key: string;
  name: string;
  size: number;
  lastModified: Date;
  metadata: TrackMetadata;
}
