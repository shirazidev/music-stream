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
  private readonly activeListenerSessions = new Map<string, number>();
  private lastSkipTriggerAt = 0;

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

  private resolveListenerSessionId(req: Request): string {
    const rawClientId = req.query.clientId;
    const clientId =
      typeof rawClientId === 'string'
        ? rawClientId.trim()
        : Array.isArray(rawClientId) && typeof rawClientId[0] === 'string'
          ? rawClientId[0].trim()
          : '';

    if (clientId) {
      return clientId.slice(0, 128);
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown-ip';
    const userAgent = req.get('user-agent') || 'unknown-agent';
    return `${ip}:${userAgent}`.slice(0, 256);
  }

  private addListenerSession(sessionId: string): void {
    const activeRequests = this.activeListenerSessions.get(sessionId) ?? 0;
    this.activeListenerSessions.set(sessionId, activeRequests + 1);

    if (activeRequests === 0) {
      this.setListenersCount(this.activeListenerSessions.size);
    }
  }

  private removeListenerSession(sessionId: string): void {
    const activeRequests = this.activeListenerSessions.get(sessionId);

    if (!activeRequests) {
      return;
    }

    if (activeRequests <= 1) {
      this.activeListenerSessions.delete(sessionId);
    } else {
      this.activeListenerSessions.set(sessionId, activeRequests - 1);
    }

    this.setListenersCount(this.activeListenerSessions.size);
  }

  private isClientAbortError(err: unknown): boolean {
    const message =
      err instanceof Error ? err.message : typeof err === 'string' ? err : '';
    const rawCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: unknown }).code
        : '';
    const code = typeof rawCode === 'string' ? rawCode : '';

    const signature = `${code} ${message}`.toLowerCase();

    return (
      signature.includes('aborted') ||
      signature.includes('aborterror') ||
      signature.includes('econnreset') ||
      signature.includes('premature close') ||
      signature.includes('socket hang up')
    );
  }

  private requestTrackSkip(reason: string): void {
    const now = Date.now();
    if (now - this.lastSkipTriggerAt < 2000) {
      this.logger.warn(`Skip suppressed (cooldown): ${reason}`);
      return;
    }

    this.lastSkipTriggerAt = now;
    this.logger.warn(`Skipping to next track: ${reason}`);
    void this.playbackEngine.skipToNext();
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
      this.requestTrackSkip('unsafe track key in response header');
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
      this.requestTrackSkip(`failed to open stream for track "${track.name}"`);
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
    const listenerSessionId = countsAsListener
      ? this.resolveListenerSessionId(req)
      : null;
    let listenerClosed = false;

    if (listenerSessionId) {
      this.addListenerSession(listenerSessionId);
    }

    const finalizeListenerSession = () => {
      if (listenerClosed) {
        return;
      }

      listenerClosed = true;

      if (listenerSessionId) {
        this.removeListenerSession(listenerSessionId);
      }

      s3Stream.destroy();
    };

    // Attach stream event handlers BEFORE piping
    s3Stream.on('error', (err: Error) => {
      if (listenerClosed || this.isClientAbortError(err)) {
        this.logger.debug(`Stream closed by client: ${err.message}`);
        return;
      }

      this.logger.error(`S3 stream error mid-flight: ${err.message}`);
      this.requestTrackSkip(
        `mid-flight stream error for track "${track.name}"`,
      );
      if (!res.writableEnded) res.end();
    });

    req.on('aborted', finalizeListenerSession);
    res.on('close', finalizeListenerSession);
    res.on('finish', finalizeListenerSession);

    s3Stream.pipe(res);
  }
}
