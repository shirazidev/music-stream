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

  /**
   * Ensure header values contain only ASCII-safe characters
   */
  private sanitizeHeaderValue(value: string): string | null {
    const sanitized = value.replace(/[^\x20-\x7E]/g, '');
    return sanitized.trim().length ? sanitized : null;
  }

  @Get('/')
  async getHomePage(@Res() res: Response): Promise<void> {

    await this.playlistService.syncTrackTime();

    const currentTrack = await this.playlistService.getCurrentTrack();

    res.render('index', {
      currentTrack: currentTrack ? currentTrack.name : null,
      trackCount: this.s3Service.getTrackCount(),
      version,
    });
  }

  /**
   * Audio streaming endpoint
   */
  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {

    await this.playlistService.syncTrackTime();

    const state = await this.playlistService.getPlaybackState();
    const track = state.currentTrack;

    if (!track) {
      this.logger.warn('No tracks available');
      res.status(503).json({
        status: 'idle',
        message: 'No tracks available',
      });
      return;
    }

    /**
     * Validate header safety BEFORE streaming
     */
    const safeTrackKey = this.sanitizeHeaderValue(track.key);

    if (!safeTrackKey) {
      this.logger.error(
        `Invalid header characters detected → skipping track: ${track.name}`,
      );

      await this.playlistService.getNextTrack();

      res.status(500).json({
        status: 'error',
        message: 'Invalid track metadata',
      });

      return;
    }

    const range = req.headers.range;
    const fileSize = track.size;

    let start = 0;
    let end = fileSize - 1;

    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);

      if (match) {
        start = parseInt(match[1], 10);

        if (match[2]) {
          end = parseInt(match[2], 10);
        }
      }

      if (start >= fileSize || end >= fileSize) {
        res.status(416).set({
          'Content-Range': `bytes */${fileSize}`,
        });
        res.end();
        return;
      }
    }

    const chunkSize = end - start + 1;

    this.logger.log(
      `Streaming "${track.name}" bytes ${start}-${end} (${chunkSize})`,
    );

    try {

      const s3Stream: Readable =
        await this.s3Service.getTrackStream(track.key, start);

      const headers: Record<string, any> = {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache, no-store',
        'X-Track-Key': safeTrackKey,
        'X-Track-Start-Time': state.trackStartedAt.toISOString(),
        'X-Server-Time': Date.now(),
      };

      if (range) {
        headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;
        headers['Content-Length'] = chunkSize;

        res.writeHead(206, headers);
      } else {
        headers['Content-Length'] = fileSize;

        res.writeHead(200, headers);
      }

      s3Stream.on('error', async (err) => {
        this.logger.error(`S3 stream error: ${err.message}`);

        await this.playlistService.getNextTrack();

        if (!res.writableEnded) {
          res.end();
        }
      });

      req.on('close', () => {
        this.logger.log('Client disconnected');
        s3Stream.destroy();
      });

      s3Stream.pipe(res);

    } catch (err: any) {

      this.logger.error(`Stream failed: ${err.message}`);

      await this.playlistService.getNextTrack();

      if (!res.headersSent) {
        res.status(500).json({
          status: 'error',
          message: 'Unable to stream track',
        });
      } else {
        res.end();
      }
    }
  }

  /**
   * Current track endpoint
   */
  @Get('/current-track')
  async getCurrentTrack() {

    await this.playlistService.syncTrackTime();

    const state = await this.playlistService.getPlaybackState();

    if (!state.currentTrack) {
      return {
        status: 'idle',
        track: null,
      };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      track: {
        key: state.currentTrack.key,
        name: state.currentTrack.name,
        size: state.currentTrack.size,
        lastModified: state.currentTrack.lastModified,
        metadata: state.currentTrack.metadata,
      },
    };
  }

  /**
   * Playback state endpoint
   */
  @Get('/playback-state')
  async getPlaybackState() {

    await this.playlistService.syncTrackTime();

    const state = await this.playlistService.getPlaybackState();

    if (!state.currentTrack) {
      return {
        status: 'idle',
        track: null,
      };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      streamUrl: `/stream?track=${encodeURIComponent(
        state.currentTrack.key,
      )}`,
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
      serverTimeMs: Date.now(),
    };
  }
}
