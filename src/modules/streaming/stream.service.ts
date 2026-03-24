import { Injectable, Logger } from '@nestjs/common';
import { Readable } from 'stream';
import type { Request, Response } from 'express';
import { PlaybackEngine } from '../playback/playback.engine';
import { TrackRepository } from '../storage/track.repository';
import { sanitizeHeaderValue } from '../../common/utils/header.util';
import { ByteRange, parseByteRange } from '../../common/utils/byte-range.util';

/**
 * Orchestrates the full streaming pipeline for a single HTTP request.
 *
 * Responsibilities:
 *  - Resolving current playback state
 *  - Validating header safety
 *  - Parsing byte-range negotiation
 *  - Opening, piping, and cleaning up the S3 stream
 *  - Triggering a track skip on unrecoverable S3 errors
 *
 * All stream lifecycle concerns live here, keeping the controller thin.
 */
@Injectable()
export class StreamService {
  private readonly logger = new Logger(StreamService.name);
  private listenersCount = 0;
  private readonly listenersObservers = new Set<(count: number) => void>();

  constructor(
    private readonly playbackEngine: PlaybackEngine,
    private readonly trackRepository: TrackRepository,
  ) {}

  getListenersCount(): number {
    return this.listenersCount;
  }

  onListenersChange(observer: (count: number) => void): () => void {
    this.listenersObservers.add(observer);
    return () => {
      this.listenersObservers.delete(observer);
    };
  }

  private setListenersCount(nextValue: number): void {
    const normalizedCount = Math.max(0, nextValue);

    if (normalizedCount === this.listenersCount) {
      return;
    }

    this.listenersCount = normalizedCount;

    for (const observer of this.listenersObservers) {
      observer(this.listenersCount);
    }
  }

  async handleStreamRequest(req: Request, res: Response): Promise<void> {
    const state = await this.playbackEngine.getPlaybackState();
    const track = state.currentTrack;

    if (!track) {
      res.status(503).json({ status: 'idle', message: 'No tracks available' });
      return;
    }

    // Validate header-safe track key before touching the response
    const safeKey = sanitizeHeaderValue(track.key);
    if (!safeKey) {
      this.logger.error(
        `Unsafe header characters in track key — skipping: "${track.name}"`,
      );
      await this.playbackEngine.skipToNext();
      res
        .status(500)
        .json({ status: 'error', message: 'Invalid track metadata' });
      return;
    }

    // Parse byte range — throws RangeError on unsatisfiable range
    let range: ByteRange;
    try {
      range = parseByteRange(req.headers.range, track.size);
    } catch {
      res
        .status(416)
        .set({ 'Content-Range': `bytes */${track.size}` })
        .end();
      return;
    }

    const streamMessage = `Streaming "${track.name}" bytes ${range.start}-${range.end} (${range.chunkSize} bytes)`;
    if (range.chunkSize <= 2) {
      this.logger.debug(streamMessage);
    } else {
      this.logger.log(streamMessage);
    }

    let s3Stream: Readable;

    try {
      s3Stream = await this.trackRepository.openStream(
        track.key,
        range.start,
        range.isPartial ? range.end : undefined,
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to open S3 stream: ${message}`);
      await this.playbackEngine.skipToNext();
      res
        .status(500)
        .json({ status: 'error', message: 'Unable to stream track' });
      return;
    }

    // Write response headers
    const headers: Record<string, string | number> = {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache, no-store',
      'X-Track-Key': safeKey,
      'X-Track-Start-Time': state.trackStartedAt.toISOString(),
      'X-Server-Time': String(Date.now()),
    };

    if (range.isPartial) {
      headers['Content-Range'] =
        `bytes ${range.start}-${range.end}/${track.size}`;
      headers['Content-Length'] = range.chunkSize;
      res.writeHead(206, headers);
    } else {
      headers['Content-Length'] = track.size;
      res.writeHead(200, headers);
    }

    // 0-1 range probes are browser capability checks, not active listeners.
    const countsAsListener = range.chunkSize > 2;
    if (countsAsListener) {
      this.setListenersCount(this.listenersCount + 1);
    }

    // Attach stream event handlers BEFORE piping
    s3Stream.on('error', (err: Error) => {
      this.logger.error(`S3 stream error mid-flight: ${err.message}`);
      void this.playbackEngine.skipToNext();
      if (!res.writableEnded) res.end();
    });

    req.on('close', () => {
      if (countsAsListener) {
        this.setListenersCount(this.listenersCount - 1);
      }
      s3Stream.destroy();
    });

    s3Stream.pipe(res);
  }
}
