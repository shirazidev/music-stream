import { Injectable, Logger } from '@nestjs/common';
import { Readable } from 'stream';
import type { Request, Response } from 'express';
import { PlaybackEngine } from '../playback/playback.engine';
import { TrackRepository } from '../storage/track.repository';
import { sanitizeHeaderValue } from '../../common/utils/header.util';
import { ByteRange, parseByteRange } from '../../common/utils/byte-range.util';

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

  private requestTrackSkip(playlistId: string): void {
    const now = Date.now();

    // Debounce track skips because multiple fast/cancelling requests
    // will trigger parallel error events. We only want to skip once
    // when storage goes down temporarily.
    if (now - this.lastSkipTriggerAt < 5000) {
      return;
    }

    this.lastSkipTriggerAt = now;
    this.logger.warn(
      `[${playlistId}] S3 stream unrecoverable — forcing track skip`,
    );
    void this.playbackEngine.skipToNext(playlistId);
  }

  async handleStreamRequest(
    req: Request,
    res: Response,
    playlistId: string,
  ): Promise<void> {
    const state = await this.playbackEngine.getPlaybackState(playlistId);

    if (!state.currentTrack || !state.durationMs) {
      res.status(503).send('Stream not available');
      return;
    }

    const { key, size, metadata } = state.currentTrack;
    const sessionId = this.resolveListenerSessionId(req);

    const requestedRange = req.headers.range;
    let byteRange: ByteRange | null = null;
    let statusCode = 200;
    let optionsStart = 0;
    let optionsEnd: number | undefined;

    if (requestedRange) {
      const parsedRange = parseByteRange(requestedRange, size);

      if (parsedRange) {
        byteRange = parsedRange;
        statusCode = 206;
        optionsStart = parsedRange.start;
        optionsEnd = parsedRange.end;
      } else {
        res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        return;
      }
    } else {
      const startMs = state.elapsedMs;
      if (startMs > 5000) {
        const offsetRatio = startMs / state.durationMs;
        optionsStart = Math.floor(size * offsetRatio);
      }
    }

    res.status(statusCode);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private',
    );

    const headers: Record<string, string | number> = {
      'icy-name':
        sanitizeHeaderValue(metadata.title ?? 'Unknown Track') ??
        'Unknown Track',
      'icy-description':
        sanitizeHeaderValue(metadata.artist ?? 'Unknown Artist') ??
        'Unknown Artist',
      'icy-url': 'https://github.com/shirazidev',
    };

    if (byteRange) {
      res.setHeader(
        'Content-Range',
        `bytes ${byteRange.start}-${byteRange.end}/${size}`,
      );
      res.setHeader('Content-Length', byteRange.end - byteRange.start + 1);
    } else {
      res.setHeader('Content-Length', size - optionsStart);
      headers['icy-pub'] = '1';
      headers['icy-br'] = '128';
    }

    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, String(v));
    }

    req.on('close', () => {
      this.removeListenerSession(sessionId);
    });

    try {
      const s3Stream = await this.trackRepository.openStream(
        key,
        optionsStart,
        optionsEnd,
      );
      this.addListenerSession(sessionId);

      s3Stream.on('error', (err) => {
        this.logger.error(
          `[${playlistId}] S3 stream error during playback`,
          err,
        );
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy();
        }
        this.requestTrackSkip(playlistId);
      });

      s3Stream.pipe(res);
    } catch (err) {
      this.logger.error(
        `[${playlistId}] Failed to open S3 stream for ${key}`,
        err,
      );
      if (!res.headersSent) {
        res.status(500).send('Upstream storage error');
      }
      this.requestTrackSkip(playlistId);
    }
  }
}
