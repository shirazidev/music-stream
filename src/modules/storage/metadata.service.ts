import { Inject, Injectable, Logger } from '@nestjs/common';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { AppConfigService } from '../../common/config/app-config.service.js';
import { Track } from '../../domain/index.js';
import { S3_CLIENT } from './s3-client.provider.js';

interface CachedTags {
  title: string | null;
  artist: string | null;
  album: string | null;
  year: number | null;
  genre: string | null;
  coverFile: string | null;
  coverMime: string | null;
}

/**
 * Reads embedded tags (title, artist, album, year, genre, cover art) from the
 * head of each audio object in S3 and keeps them in a persistent disk cache.
 *
 * Only the leading tag block is downloaded — never the whole file.
 */
@Injectable()
export class MetadataService {
  private readonly logger = new Logger(MetadataService.name);
  private readonly cacheDir = path.join(process.cwd(), '.cache');
  private readonly coversDir = path.join(this.cacheDir, 'covers');
  private readonly cacheFile = path.join(this.cacheDir, 'metadata.json');

  /** Used when the file has no ID3v2 header (m4a, flac, ogg…) */
  private readonly defaultHeadBytes = 1024 * 1024;
  /** Upper bound so a malformed tag size can't trigger a huge download */
  private readonly maxHeadBytes = 16 * 1024 * 1024;
  private readonly failureRetryMs = 10 * 60 * 1000;

  private cache: Record<string, CachedTags> = {};
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly failedAt = new Map<string, number>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: AppConfigService,
  ) {}

  load(): void {
    try {
      fs.mkdirSync(this.coversDir, { recursive: true });
      if (fs.existsSync(this.cacheFile)) {
        this.cache = JSON.parse(
          fs.readFileSync(this.cacheFile, 'utf8'),
        ) as Record<string, CachedTags>;
        this.logger.log(
          `Metadata cache loaded (${Object.keys(this.cache).length} entries)`,
        );
      }
    } catch {
      this.logger.warn('Could not read metadata cache — starting fresh');
      this.cache = {};
    }
  }

  /** Copy any cached tags onto the track (synchronous, no I/O). */
  apply(track: Track): void {
    const tags = this.cache[track.key];
    if (!tags) return;

    const metadata = track.metadata;
    metadata.title = tags.title ?? metadata.title;
    metadata.artist = tags.artist ?? metadata.artist;
    metadata.album = tags.album ?? metadata.album;
    metadata.year = tags.year;
    metadata.genre = tags.genre;
    metadata.coverUrl = tags.coverFile
      ? `/covers/${this.coverId(track.key)}`
      : null;
    track.name = metadata.title ?? track.name;
  }

  /**
   * Make sure tags for this track are loaded. Resolves after at most
   * `timeoutMs` — a slow fetch keeps running and lands in the cache later.
   */
  async ensure(track: Track, timeoutMs = 4000): Promise<void> {
    if (this.cache[track.key]) {
      this.apply(track);
      return;
    }

    const failedAt = this.failedAt.get(track.key);
    if (failedAt && Date.now() - failedAt < this.failureRetryMs) {
      return;
    }

    let job = this.inflight.get(track.key);
    if (!job) {
      job = this.fetchTags(track).finally(() =>
        this.inflight.delete(track.key),
      );
      this.inflight.set(track.key, job);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      job,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    clearTimeout(timer);
    this.apply(track);
  }

  /** Absolute path + mime of a cover by its public id, if it exists. */
  getCover(id: string): { filePath: string; mime: string } | null {
    if (!/^[a-f0-9]{40}$/.test(id)) return null;

    for (const [key, tags] of Object.entries(this.cache)) {
      if (tags.coverFile && this.coverId(key) === id) {
        const filePath = path.join(this.coversDir, tags.coverFile);
        return fs.existsSync(filePath)
          ? { filePath, mime: tags.coverMime ?? 'image/jpeg' }
          : null;
      }
    }
    return null;
  }

  // ─── Internal Helpers ──────────────────────────────────────────────────────

  private coverId(key: string): string {
    return createHash('sha1').update(key).digest('hex');
  }

  private async fetchTags(track: Track): Promise<void> {
    try {
      const head = await this.readHead(track.key);
      const { parseBuffer, selectCover } = await import('music-metadata');
      const meta = await parseBuffer(
        head,
        { mimeType: this.guessMime(track.key), size: track.size },
        { duration: false, skipPostHeaders: true },
      );

      const common = meta.common;
      const tags: CachedTags = {
        title: this.clean(common.title),
        artist: this.clean(common.artist ?? common.albumartist),
        album: this.clean(common.album),
        year: common.year ?? null,
        genre: this.clean(common.genre?.[0]),
        coverFile: null,
        coverMime: null,
      };

      const cover = selectCover(common.picture);
      if (cover?.data?.length) {
        const ext = cover.format.includes('png') ? 'png' : 'jpg';
        const fileName = `${this.coverId(track.key)}.${ext}`;
        await fs.promises.writeFile(
          path.join(this.coversDir, fileName),
          cover.data,
        );
        tags.coverFile = fileName;
        tags.coverMime = ext === 'png' ? 'image/png' : 'image/jpeg';
      }

      this.cache[track.key] = tags;
      this.failedAt.delete(track.key);
      this.schedulePersist();
    } catch (error) {
      this.failedAt.set(track.key, Date.now());
      this.logger.warn(
        `Tag parse failed for ${track.key}: ${(error as Error).message}`,
      );
    }
  }

  /** Download just enough bytes to cover the leading tag block. */
  private async readHead(key: string): Promise<Uint8Array> {
    const header = await this.readRange(key, 10);
    let length = this.defaultHeadBytes;

    if (header.length === 10 && header.toString('latin1', 0, 3) === 'ID3') {
      // ID3v2 size is a 28-bit "syncsafe" integer
      const tagSize =
        ((header[6] & 0x7f) << 21) |
        ((header[7] & 0x7f) << 14) |
        ((header[8] & 0x7f) << 7) |
        (header[9] & 0x7f);
      const footerSize = header[5] & 0x10 ? 10 : 0;
      // Include a few audio frames so the format parser has something to read
      length = tagSize + 10 + footerSize + 64 * 1024;
    }

    return this.readRange(key, Math.min(length, this.maxHeadBytes));
  }

  /**
   * Read the first `length` bytes. Stops reading early even if the storage
   * backend ignores the Range header and sends the whole object.
   */
  private async readRange(key: string, length: number): Promise<Buffer> {
    const response = await this.s3.send(
      new GetObjectCommand({
        Bucket: this.config.s3.bucketName,
        Key: key,
        Range: `bytes=0-${length - 1}`,
      }),
    );

    if (!response.Body) {
      throw new Error('empty body');
    }

    const stream = response.Body as Readable;
    const chunks: Buffer[] = [];
    let received = 0;

    try {
      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk as Uint8Array);
        chunks.push(buffer);
        received += buffer.length;
        if (received >= length) break;
      }
    } finally {
      stream.destroy();
    }

    return Buffer.concat(chunks).subarray(0, length);
  }

  private guessMime(key: string): string {
    const ext = key.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'm4a':
      case 'aac':
        return 'audio/mp4';
      case 'ogg':
        return 'audio/ogg';
      case 'wav':
        return 'audio/wav';
      case 'flac':
        return 'audio/flac';
      default:
        return 'audio/mpeg';
    }
  }

  private clean(value: string | undefined | null): string | null {
    const trimmed = value?.replace(/\0/g, '').trim();
    return trimmed ? trimmed : null;
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      fs.promises
        .writeFile(this.cacheFile, JSON.stringify(this.cache, null, 2))
        .catch(() => this.logger.warn('Could not persist metadata cache'));
    }, 1000);
  }
}
