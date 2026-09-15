import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import { AppConfigService } from '../../common/config/app-config.service.js';
import { Track, TrackMetadata } from '../../domain/index.js';
import { DurationCacheService } from './duration-cache.service.js';
import { MetadataService } from './metadata.service.js';
import { S3_CLIENT } from './s3-client.provider.js';

/**
 * Owns all read access to the track catalogue stored in S3.
 *
 * Responsibilities:
 *  - Listing available tracks (with periodic refresh)
 *  - Resolving track duration (via embedded ID3 tags, falling back to bitrate estimate)
 *  - Opening a readable byte-range stream for a given track key
 */
@Injectable()
export class TrackRepository implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TrackRepository.name);

  private tracks: Track[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  /** 128 kbps assumed when no ID3 duration tag is found */
  private readonly assumedBitrateKbps = 128;
  private readonly refreshIntervalMs = 5 * 60 * 1000;
  private readonly supportedAudioExtensions = [
    '.mp3',
    '.m4a',
    '.aac',
    '.ogg',
    '.wav',
    '.flac',
  ];

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: AppConfigService,
    private readonly durationCache: DurationCacheService,
    private readonly metadataService: MetadataService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.durationCache.load();
    this.metadataService.load();
    await this.refresh();
    this.refreshTimer = setInterval(() => {
      this.refresh().catch((err) =>
        this.logger.error('Periodic track-list refresh failed', err),
      );
    }, this.refreshIntervalMs);
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  getAll(): Track[] {
    return this.tracks;
  }

  getPlaylists(): string[] {
    const ids = new Set(this.tracks.map((t) => t.playlistId));
    return Array.from(ids).sort();
  }

  getByPlaylist(playlistId: string): Track[] {
    return this.tracks.filter((t) => t.playlistId === playlistId);
  }

  getCount(): number {
    return this.tracks.length;
  }

  /** Load embedded tags + cover art for a track (bounded wait). */
  ensureMetadata(track: Track): Promise<void> {
    return this.metadataService.ensure(track);
  }

  /**
   * Return an open readable stream starting at `startByte`.
   * The caller is responsible for piping / destroying the stream.
   */
  async openStream(
    key: string,
    startByte = 0,
    endByte?: number,
  ): Promise<Readable> {
    const s3Config = this.config.s3;
    const command = new GetObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
      Range:
        startByte > 0 || typeof endByte === 'number'
          ? `bytes=${startByte}-${typeof endByte === 'number' ? endByte : ''}`
          : undefined,
    });

    const response = await this.s3.send(command);

    if (!response.Body) {
      throw new Error(`S3 returned no body for key: ${key}`);
    }

    return response.Body as Readable;
  }

  /**
   * Resolve the duration for a track in milliseconds.
   * Order of preference: cached metadata → disk duration cache → ID3 parse → bitrate estimate.
   */
  async resolveDurationMs(track: Track): Promise<number> {
    if (track.metadata.durationMs && track.metadata.durationMs > 0) {
      return track.metadata.durationMs;
    }

    const cached = this.durationCache.get(track.key);
    if (cached) {
      track.metadata.durationMs = cached;
      return cached;
    }

    const parsed = await this.parseDurationFromS3(track.key);
    if (parsed) {
      track.metadata.durationMs = parsed;
      this.durationCache.set(track.key, parsed);
      return parsed;
    }

    return this.estimateDurationMs(track.size);
  }

  // ─── Internal Helpers ──────────────────────────────────────────────────────

  async refresh(): Promise<void> {
    const s3Config = this.config.s3;
    const freshTracks: Track[] = [];

    try {
      const prefixesToTry = this.buildPrefixCandidates(s3Config.musicPrefix);

      for (const prefix of prefixesToTry) {
        const listedTracks = await this.listTracksByPrefix(
          prefix,
          s3Config.bucketName,
        );
        if (listedTracks.length > 0) {
          freshTracks.push(...listedTracks);
          if (prefix !== s3Config.musicPrefix) {
            this.logger.warn(
              `Configured prefix "${s3Config.musicPrefix}" returned no tracks; using fallback prefix "${prefix}"`,
            );
          }
          break;
        }
      }

      this.tracks = freshTracks;
      this.logger.log(`Track list refreshed: ${freshTracks.length} tracks`);
    } catch (err) {
      this.logger.error('Failed to refresh track list from S3', err);
    }
  }

  private buildPrefixCandidates(configuredPrefix: string): string[] {
    const trimmed = (configuredPrefix ?? '').trim();
    const withoutLeadingSlash = trimmed.replace(/^\/+/, '');
    const withoutTrailingSlash = withoutLeadingSlash.replace(/\/+$/, '');
    const normalizedWithSlash = withoutTrailingSlash
      ? `${withoutTrailingSlash}/`
      : '';

    const candidates = [
      trimmed,
      withoutLeadingSlash,
      withoutTrailingSlash,
      normalizedWithSlash,
      '',
    ];

    return [...new Set(candidates.filter((c) => c !== undefined))];
  }

  private async listTracksByPrefix(
    prefix: string,
    bucketName: string,
  ): Promise<Track[]> {
    const tracks: Track[] = [];
    let continuationToken: string | undefined;

    do {
      const command = new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      });

      const response = await this.s3.send(command);

      for (const obj of response.Contents ?? []) {
        if (
          obj.Key &&
          this.isSupportedAudioKey(obj.Key) &&
          obj.Size &&
          obj.Size > 0
        ) {
          tracks.push(this.buildTrack(obj.Key, obj.Size, obj.LastModified));
        }
      }

      continuationToken = response.NextContinuationToken;
    } while (continuationToken);

    return tracks;
  }

  private isSupportedAudioKey(key: string): boolean {
    const lower = key.toLowerCase();
    return this.supportedAudioExtensions.some((ext) => lower.endsWith(ext));
  }

  private buildTrack(key: string, size: number, lastModified?: Date): Track {
    const metadata = this.parseMetadataFromKey(key);

    const cachedDuration = this.durationCache.get(key);
    if (cachedDuration) {
      metadata.durationMs = cachedDuration;
    }

    const s3Config = this.config.s3;
    const prefix = s3Config.musicPrefix
      ? s3Config.musicPrefix.replace(/^\/+/, '')
      : '';
    let relativeKey = key;
    if (prefix && key.startsWith(prefix)) {
      relativeKey = key.slice(prefix.length);
    }
    relativeKey = relativeKey.replace(/^\/+/, '');

    const parts = relativeKey.split('/');
    const playlistId = parts.length > 1 ? parts[0] : 'default';

    const track: Track = {
      key,
      name: metadata.title ?? key.split('/').pop() ?? 'Unknown Track',
      playlistId,
      size,
      lastModified: lastModified ?? new Date(),
      metadata,
    };
    this.metadataService.apply(track);
    return track;
  }

  private parseMetadataFromKey(key: string): TrackMetadata {
    const rawName = key.split('/').pop() ?? key;
    const baseName = rawName.replace(/\.[a-z0-9]{2,4}$/i, '');
    const parts = baseName
      .split(' - ')
      .map((p) => p.trim())
      .filter(Boolean);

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

  private async parseDurationFromS3(key: string): Promise<number | null> {
    const s3Config = this.config.s3;
    let stream: import('stream').Readable | null = null;
    try {
      const command = new GetObjectCommand({
        Bucket: s3Config.bucketName,
        Key: key,
      });
      const response = await this.s3.send(command);
      if (!response.Body) return null;

      stream = response.Body as import('stream').Readable;

      const { parseStream } = await import('music-metadata');
      const meta = await parseStream(stream, {
        mimeType: 'audio/mpeg',
      });

      return meta.format.duration
        ? Math.round(meta.format.duration * 1000)
        : null;
    } catch (error) {
      this.logger.warn(`Duration parse failed for: ${key}`);
      return null;
    } finally {
      if (stream) {
        stream.destroy();
      }
    }
  }

  private estimateDurationMs(sizeBytes: number): number {
    const bytesPerSecond = (this.assumedBitrateKbps * 1000) / 8;
    return Math.max(1000, Math.round((sizeBytes / bytesPerSecond) * 1000));
  }
}
