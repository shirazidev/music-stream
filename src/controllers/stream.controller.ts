import { Controller, Get, Logger, Req, Res } from '@nestjs/common';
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
      currentTrack: currentTrack ? currentTrack.name : 'No track playing',
      trackCount: this.s3Service.getTrackCount(),
    });
  }

  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    res.set({
      'Content-Type': 'audio/mpeg',
      'Transfer-Encoding': 'chunked',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
    });

    const streamNextTrack = async (): Promise<void> => {
      if (res.writableEnded || res.destroyed) {
        return;
      }

      const track = this.playlistService.getNextTrack();
      if (!track) {
        this.logger.warn('No tracks available for streaming');
        res.end();
        return;
      }

      this.logger.log(`Streaming: ${track.name}`);

      try {
        const s3Stream: Readable = await this.s3Service.getTrackStream(
          track.key,
        );

        s3Stream.on('error', (err) => {
          this.logger.error(
            `S3 stream error on "${track.name}", skipping`,
            err.message,
          );
          s3Stream.destroy();
          streamNextTrack();
        });

        s3Stream.on('end', () => {
          this.logger.log(`Finished: ${track.name}`);
          streamNextTrack();
        });

        s3Stream.pipe(res, { end: false });
      } catch (err: any) {
        this.logger.error(
          `Failed to get stream for "${track.name}", skipping`,
          err.message,
        );
        streamNextTrack();
      }
    };

    req.on('close', () => {
      this.logger.log('Client disconnected from stream');
    });

    await streamNextTrack();
  }

  @Get('/current-track')
  getCurrentTrack() {
    const track = this.playlistService.getCurrentTrack();
    if (!track) {
      return { status: 'idle', track: null };
    }
    return {
      status: 'playing',
      track: {
        name: track.name,
        key: track.key,
        size: track.size,
        lastModified: track.lastModified,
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
    };
  }
}
