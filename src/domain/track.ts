export interface TrackMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  durationMs: number | null;
  year?: number | null;
  genre?: string | null;
  /** Public URL of the embedded cover art, when the file has one */
  coverUrl?: string | null;
}

export interface Track {
  key: string;
  name: string;
  playlistId: string;
  size: number;
  lastModified: Date;
  metadata: TrackMetadata;
}
