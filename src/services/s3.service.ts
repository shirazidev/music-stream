import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, s3Config } from '../config/s3.config';
import { Readable } from 'stream';
import { parseStream } from 'music-metadata';

export interface S3TrackMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  durationMs: number | null;
}

export interface S3Track {
  key: string;
  name: string;
  size: number;
  lastModified: Date;
  metadata: S3TrackMetadata;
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
    } catch (error: any) {
      this.logger.error(
        'Initial track list load failed — server will retry in background',
        error.message || error,
      );
    }

    this.refreshTimer = setInterval(() => {
      this.refreshTrackList().catch((err) =>
        this.logger.error('Failed to refresh track list', err),
      );
    }, this.refreshIntervalMs);
  }

  private buildMetadataFromKey(key: string): S3TrackMetadata {
    const rawName = key.split('/').pop() || key;
    const baseName = rawName.replace(/\.mp3$/i, '');
    const parts = baseName.split(' - ').map((part) => part.trim()).filter(Boolean);

    if (parts.length >= 2) {
      return {
        artist: parts[0],
        title: parts.slice(1).join(' - '),
        album: null,
        durationMs: null,
      };
    }

    return {
      artist: null,
      title: baseName,
      album: null,
      durationMs: null,
    };
  }

  async fetchTrackMetadata(key: string, size: number): Promise<S3TrackMetadata> {
    const command = new GetObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
    });

    try {
      const response = await s3Client.send(command);

      if (!response.Body) {
        return this.buildMetadataFromKey(key);
      }

      const stream = response.Body as Readable;

      const metadata = await parseStream(stream, {
        mimeType: 'audio/mpeg',
      });

      const durationMs = metadata.format.duration
        ? Math.round(metadata.format.duration * 1000)
        : null;

      return {
        title: metadata.common.title || null,
        artist: metadata.common.artist || null,
        album: metadata.common.album || null,
        durationMs,
      };
    } catch (error) {
      this.logger.warn(`Metadata parsing failed for ${key}`);
      return this.buildMetadataFromKey(key);
    }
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
              const metadata = await this.fetchTrackMetadata(obj.Key, obj.Size);

              tracks.push({
                key: obj.Key,
                name: metadata.title || obj.Key.split('/').pop() || 'Unknown Track',
                size: obj.Size,
                lastModified: obj.LastModified || new Date(),
                metadata,
              });
            }
          }
        }

        continuationToken = response.NextContinuationToken;
      } while (continuationToken);

      this.cachedTracks = tracks;

      this.logger.log(
        `Refreshed track list: ${tracks.length} tracks found`,
      );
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

  async getTrackStream(key: string, startByte = 0): Promise<Readable> {
    const command = new GetObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
      Range: startByte > 0 ? `bytes=${startByte}-` : undefined,
    });

    const response = await s3Client.send(command);

    if (!response.Body) {
      throw new Error(`No body returned for key: ${key}`);
    }

    return response.Body as Readable;
  }
}
