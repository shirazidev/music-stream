import { Controller, Get, Logger, Req, Res } from '@nestjs/common';
import { version } from '../../package.json';
import type { Request, Response } from 'express';
import { S3Service } from '../services/s3.service';
import { PlaylistService } from '../services/playlist.service';
import { Readable } from 'stream';

@Controller()
export class StreamController {
  private readonly logger = new Logger(StreamController.name);

  constructor(
    private readonly s3Service: S3Service,
    private readonly playlistService: PlaylistService,
  ) {}

  @Get('/')
  getHomePage(@Res() res: Response): void {
    const currentTrack = this.playlistService.getCurrentTrack();
    res.render('index', {
      currentTrack: currentTrack ? currentTrack.name : null,
      trackCount: this.s3Service.getTrackCount(),
      version,
    });
  }

  /**
   * Audio stream endpoint
   * Streams current track starting from proper byte offset based on elapsed time
   */
  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    const syncState = this.playlistService.getPlaybackState();
    const currentTrack = syncState.currentTrack;

    if (!currentTrack) {
      this.logger.warn('No tracks available for streaming');
      res.status(503).json({ status: 'idle', message: 'No tracks available' });
      return;
    }

    res.set({
      'Content-Type': 'audio/mpeg',
      // ❌ حذف Transfer-Encoding: chunked برای پخش صحیح رسانه‌ها
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
      'X-Track-Start-Time': syncState.trackStartedAt.toISOString(),
      'X-Track-Key': currentTrack.key,
    });

    this.logger.log(`Client joined stream for: ${currentTrack.name}`);

    try {
      const startedAt = syncState.trackStartedAt.getTime();
      const elapsedMs = Math.max(0, Date.now() - startedAt);
      const rangeStart = this.playlistService.getByteOffsetForElapsedMs(elapsedMs);
      const s3Stream: Readable = await this.s3Service.getTrackStream(
        currentTrack.key,
        rangeStart,
      );

      // ✅ وقتی فایل تمام شد، پاسخ را ببند تا کلاینت متوجه پایان ترک شود
      s3Stream.on('end', () => {
        this.logger.log(`Stream finished for: ${currentTrack.name}`);
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      });

      s3Stream.on('error', (err) => {
        this.logger.error(
          `S3 stream error on "${currentTrack.name}"`,
          err.message,
        );
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      });

      req.on('close', () => {
        this.logger.log('Client disconnected from stream');
        s3Stream.destroy();
      });

      s3Stream.pipe(res);
    } catch (err: any) {
      this.logger.error(
        `Failed to get stream for "${currentTrack.name}"`,
        err.message,
      );
      if (!res.headersSent) {
        res.status(500).json({ status: 'error', message: 'Unable to stream track' });
        return;
      }
      res.end();
    }
  }

  /**
   * Track info endpoint
   */
  @Get('/current-track')
  getCurrentTrack() {
    const state = this.playlistService.getPlaybackState();
    if (!state.currentTrack) {
      return { status: 'idle', track: null };
    }

    return {
      status: 'playing',
      track: {
        name: state.currentTrack.name,
        key: state.currentTrack.key,
        size: state.currentTrack.size,
        lastModified: state.currentTrack.lastModified,
        metadata: state.currentTrack.metadata,
      },
      startedAt: state.trackStartedAt.toISOString(),
      serverTimeMs: Date.now(), // ✅ کلید عددی برای sync دقیق
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
    };
  }

  /**
   * Playback state — main sync endpoint
   */
  @Get('/playback-state')
  getPlaybackState() {
    const state = this.playlistService.getPlaybackState();
    if (!state.currentTrack) {
      return { status: 'idle', track: null };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(), // ✅ اضافه شد — برای drift اصلاح دقیق‌تر
      startedAt: state.trackStartedAt.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      streamUrl: `/stream?track=${encodeURIComponent(state.currentTrack.key)}`,
      track: {
        key: state.currentTrack.key,
        name: state.currentTrack.name,
        size: state.currentTrack.size,
        lastModified: state.currentTrack.lastModified,
        metadata: state.currentTrack.metadata,
      },
    };
  }

  @Get('/health')
  getHealth() {
    return {
      status: 'ok',
      uptime: process.uptime(),
      trackCount: this.s3Service.getTrackCount(),
      timestamp: new Date().toISOString(),
      serverTimeMs: Date.now(), // برای سازگاری با سینک کلاینت
    };
  }
}
