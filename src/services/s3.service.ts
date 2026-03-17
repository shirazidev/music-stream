import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, s3Config } from '../config/s3.config';
import { Readable } from 'stream';

export interface S3Track {
  key: string;
  name: string;
  size: number;
  lastModified: Date;
}

@Injectable()
export class S3Service implements OnModuleInit {
  private readonly logger = new Logger(S3Service.name);
  private cachedTracks: S3Track[] = [];
  private refreshIntervalMs = 5 * 60 * 1000;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  async onModuleInit(): Promise<void> {
    try {
      await this.refreshTrackList();
    } catch (error) {
      this.logger.error('Initial track list load failed — server will retry in background', error.message || error);
    }

    this.refreshTimer = setInterval(() => {
      this.refreshTrackList().catch((err) =>
        this.logger.error('Failed to refresh track list', err),
      );
    }, this.refreshIntervalMs);
  }

  async refreshTrackList(): Promise<void> {
    try {
      const tracks: S3Track[] = [];
      let continuationToken: string | undefined;

      do {
        const command = new ListObjectsV2Command({
          Bucket: s3Config.bucketName,
          Prefix: s3Config.musicPrefix,
          ContinuationToken: continuationToken,
        });

        const response = await s3Client.send(command);

        if (response.Contents) {
          for (const obj of response.Contents) {
            if (
              obj.Key &&
              obj.Key.toLowerCase().endsWith('.mp3') &&
              obj.Size &&
              obj.Size > 0
            ) {
              const name = obj.Key.split('/').pop() || obj.Key;
              tracks.push({
                key: obj.Key,
                name: name.replace(/\.mp3$/i, ''),
                size: obj.Size,
                lastModified: obj.LastModified || new Date(),
              });
            }
          }
        }

        continuationToken = response.NextContinuationToken;
      } while (continuationToken);

      this.cachedTracks = tracks;
      this.logger.log(`Refreshed track list: ${tracks.length} tracks found`);
    } catch (error) {
      this.logger.error('Error refreshing track list from S3', error);
    }
  }

  getTracks(): S3Track[] {
    return this.cachedTracks;
  }

  getTrackCount(): number {
    return this.cachedTracks.length;
  }

  async getTrackStream(key: string): Promise<Readable> {
    const command = new GetObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
    });

    const response = await s3Client.send(command);

    if (!response.Body) {
      throw new Error(`No body returned for key: ${key}`);
    }

    return response.Body as Readable;
  }
}
