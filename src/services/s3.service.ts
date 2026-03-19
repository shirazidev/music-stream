import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, s3Config } from '../config/s3.config';
import { Readable } from 'stream';
import { parseStream } from 'music-metadata';
import * as fs from 'fs';
import * as path from 'path';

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

  private durationCache: Record<string, number> = {};

  private readonly cacheFile = path.join(process.cwd(), 'duration-cache.json');

  private refreshIntervalMs = 5 * 60 * 1000;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  async onModuleInit(): Promise<void> {
    this.loadDurationCache();

    await this.refreshTrackList();

    this.refreshTimer = setInterval(() => {
      this.refreshTrackList().catch((err) =>
        this.logger.error('Failed to refresh track list', err),
      );
    }, this.refreshIntervalMs);
  }

  private loadDurationCache() {
    try {
      if (fs.existsSync(this.cacheFile)) {
        const raw = fs.readFileSync(this.cacheFile, 'utf8');
        this.durationCache = JSON.parse(raw);
        this.logger.log(
          `Loaded duration cache (${Object.keys(this.durationCache).length} entries)`,
        );
      }
    } catch (err) {
      this.logger.warn('Failed to load duration cache');
    }
  }

  private saveDurationCache() {
    try {
      fs.writeFileSync(
        this.cacheFile,
        JSON.stringify(this.durationCache, null, 2),
      );
    } catch {
      this.logger.warn('Failed to write duration cache');
    }
  }

  private buildMetadataFromKey(key: string): S3TrackMetadata {
    const rawName = key.split('/').pop() || key;
    const baseName = rawName.replace(/\.mp3$/i, '');

    const parts = baseName.split(' - ').map((p) => p.trim()).filter(Boolean);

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

  async ensureTrackDuration(track: S3Track): Promise<number | null> {
    if (track.metadata.durationMs) {
      return track.metadata.durationMs;
    }

    if (this.durationCache[track.key]) {
      track.metadata.durationMs = this.durationCache[track.key];
      return track.metadata.durationMs;
    }

    try {
      this.logger.debug(`Parsing duration for ${track.key}`);

      const command = new GetObjectCommand({
        Bucket: s3Config.bucketName,
        Key: track.key,
      });

      const response = await s3Client.send(command);

      if (!response.Body) {
        return null;
      }

      const stream = response.Body as Readable;

      const metadata = await parseStream(stream, {
        mimeType: 'audio/mpeg',
      });

      const durationMs = metadata.format.duration
        ? Math.round(metadata.format.duration * 1000)
        : null;

      if (durationMs) {
        track.metadata.durationMs = durationMs;
        this.durationCache[track.key] = durationMs;
        this.saveDurationCache();
      }

      return durationMs;
    } catch {
      this.logger.warn(`Metadata parsing failed for ${track.key}`);
      return null;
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
              const metadata = this.buildMetadataFromKey(obj.Key);

              if (this.durationCache[obj.Key]) {
                metadata.durationMs = this.durationCache[obj.Key];
              }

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
