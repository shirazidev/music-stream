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
   * Audio streaming endpoint
   * Supports HTTP Range for proper browser playback
   */
  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    const state = this.playlistService.getPlaybackState();
    const track = state.currentTrack;

    if (!track) {
      this.logger.warn('No tracks available');
      res.status(503).json({ status: 'idle', message: 'No tracks available' });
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
      // ✅ بساز Range در قالب رشته
      const rangeHeader = `bytes=${start}-${end}`;

      const s3Stream: Readable = await this.s3Service.getTrackStream(
        track.key,
        rangeHeader,
      );

      const headers: Record<string, any> = {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache, no-store',
        'X-Track-Key': track.key,
        'X-Track-Start-Time': state.trackStartedAt.toISOString(),
      };

      if (range) {
        headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`;
        headers['Content-Length'] = chunkSize;

        res.writeHead(206, headers);
      } else {
        headers['Content-Length'] = fileSize;
        res.writeHead(200, headers);
      }

      s3Stream.on('error', (err) => {
        this.logger.error(`S3 stream error: ${err.message}`);
        if (!res.writableEnded) res.end();
      });

      req.on('close', () => {
        this.logger.log('Client disconnected');
        s3Stream.destroy();
      });

      s3Stream.pipe(res);
    } catch (err: any) {
      this.logger.error(`Stream failed: ${err.message}`);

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
  getCurrentTrack() {
    const state = this.playlistService.getPlaybackState();

    if (!state.currentTrack) {
      return { status: 'idle', track: null };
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
   * Main playback sync endpoint
   */
  @Get('/playback-state')
  getPlaybackState() {
    const state = this.playlistService.getPlaybackState();

    if (!state.currentTrack) {
      return { status: 'idle', track: null };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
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
      serverTimeMs: Date.now(),
    };
  }
}
