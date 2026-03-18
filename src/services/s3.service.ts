import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, s3Config } from '../config/s3.config';
import { Readable } from 'stream';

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
      this.logger.error('Initial track list load failed — server will retry in background', error.message || error);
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

  private parseID3Tag(buffer: Buffer): S3TrackMetadata | null {
    try {
      if (buffer.length < 10 || buffer.toString('ascii', 0, 3) !== 'ID3') {
        return null;
      }

      const size = this.decodeSynchsafeInteger(buffer.slice(6, 10));
      const tagEnd = 10 + size;

      if (buffer.length < tagEnd) return null;

      let artist: string | null = null;
      let title: string | null = null;
      let album: string | null = null;

      for (let offset = 10; offset < tagEnd - 10; offset += 4) {
        const frameId = buffer.toString('ascii', offset, offset + 3);
        const frameSize = this.decodeSynchsafeInteger(buffer.slice(offset + 4, offset + 8));
        const frameData = buffer.slice(offset + 8, offset + 8 + frameSize);

        if (frameId === 'TPE1') artist = frameData.toString('utf8').trim();
        else if (frameId === 'TIT2') title = frameData.toString('utf8').trim();
        else if (frameId === 'TALB') album = frameData.toString('utf8').trim();
      }

      return {
        artist: artist || null,
        title: title || null,
        album: album || null,
        durationMs: null,
      };
    } catch {
      return null;
    }
  }

  private decodeSynchsafeInteger(buffer: Buffer): number {
    let result = 0;
    for (let i = 0; i < buffer.length; i++) {
      result = (result << 7) | buffer[i];
    }
    return result;
  }

  async fetchTrackMetadata(key: string, size: number): Promise<S3TrackMetadata> {
    const command = new GetObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
      Range: `bytes=0-${Math.min(50000, size - 1)}`,
    });

    try {
      const response = await s3Client.send(command);
      if (!response.Body) {
        return this.buildMetadataFromKey(key);
      }

      const chunks: Buffer[] = [];
      for await (const chunk of response.Body as any) {
        chunks.push(Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);

      const id3Metadata = this.parseID3Tag(buffer);
      if (id3Metadata && (id3Metadata.title || id3Metadata.artist)) {
        return {
          ...id3Metadata,
          album: id3Metadata.album || null,
        };
      }

      return this.buildMetadataFromKey(key);
    } catch {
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
                name: metadata.title || 'Unknown Track',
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
