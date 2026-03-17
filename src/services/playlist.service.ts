import { Injectable, Logger } from '@nestjs/common';
import { S3Service, S3Track } from './s3.service';

@Injectable()
export class PlaylistService {
  private readonly logger = new Logger(PlaylistService.name);
  private shuffledPlaylist: S3Track[] = [];
  private currentIndex = 0;
  private currentTrack: S3Track | null = null;
  private lastPlayedKey: string | null = null;

  constructor(private readonly s3Service: S3Service) {}

  private shuffle(tracks: S3Track[]): S3Track[] {
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  private rebuildPlaylist(): void {
    const tracks = this.s3Service.getTracks();
    if (tracks.length === 0) {
      this.shuffledPlaylist = [];
      return;
    }

    this.shuffledPlaylist = this.shuffle(tracks);

    if (
      this.lastPlayedKey &&
      this.shuffledPlaylist.length > 1 &&
      this.shuffledPlaylist[0].key === this.lastPlayedKey
    ) {
      const swapIdx =
        1 + Math.floor(Math.random() * (this.shuffledPlaylist.length - 1));
      [this.shuffledPlaylist[0], this.shuffledPlaylist[swapIdx]] = [
        this.shuffledPlaylist[swapIdx],
        this.shuffledPlaylist[0],
      ];
    }

    this.currentIndex = 0;
  }

  getNextTrack(): S3Track | null {
    const tracks = this.s3Service.getTracks();
    if (tracks.length === 0) {
      this.logger.warn('No tracks available');
      return null;
    }

    if (
      this.shuffledPlaylist.length === 0 ||
      this.currentIndex >= this.shuffledPlaylist.length
    ) {
      this.rebuildPlaylist();
    }

    if (this.shuffledPlaylist.length === 0) {
      return null;
    }

    const track = this.shuffledPlaylist[this.currentIndex];
    this.currentIndex++;
    this.currentTrack = track;
    this.lastPlayedKey = track.key;
    this.logger.log(`Next track: ${track.name}`);
    return track;
  }

  getCurrentTrack(): S3Track | null {
    return this.currentTrack;
  }
}
