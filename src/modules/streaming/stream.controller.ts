import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { version } from '../../../package.json';
import { PlaybackEngine } from '../playback/playback.engine';
import { TrackRepository } from '../storage/track.repository';
import { StreamService } from './stream.service';

/**
 * Thin HTTP layer — one method per route, zero business logic.
 *
 * All real work is delegated to StreamService (streaming pipeline)
 * and PlaybackEngine (state queries).
 */
@Controller()
export class StreamController {
  constructor(
    private readonly streamService: StreamService,
    private readonly playbackEngine: PlaybackEngine,
    private readonly trackRepository: TrackRepository,
  ) {}

  @Get('/')
  async getHomePage(@Res() res: Response): Promise<void> {
    const state = await this.playbackEngine.getPlaybackState();
    res.render('index', {
      currentTrack: state.currentTrack?.name ?? null,
      previousTrack: state.previousTrack?.name ?? null,
      nextTrack: state.nextTrack?.name ?? null,
      trackCount: this.trackRepository.getCount(),
      listenersCount: this.streamService.getListenersCount(),
      version,
    });
  }

  @Get('/embed/player')
  getEmbedPlayer(@Res() res: Response): void {
    res.render('embed/player');
  }

  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.streamService.handleStreamRequest(req, res);
  }

  @Get('/current-track')
  async getCurrentTrack() {
    const state = await this.playbackEngine.getPlaybackState();

    if (!state.currentTrack) {
      return { status: 'idle', track: null, listeners: this.streamService.getListenersCount() };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      track: state.currentTrack,
      previousTrack: state.previousTrack,
      nextTrack: state.nextTrack,
      listeners: this.streamService.getListenersCount(),
    };
  }

  @Get('/playback-state')
  async getPlaybackState() {
    const state = await this.playbackEngine.getPlaybackState();

    if (!state.currentTrack) {
      return { status: 'idle', track: null, listeners: this.streamService.getListenersCount() };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      streamUrl: `/stream?track=${encodeURIComponent(state.currentTrack.key)}`,
      track: state.currentTrack,
      previousTrack: state.previousTrack,
      nextTrack: state.nextTrack,
      listeners: this.streamService.getListenersCount(),
    };
  }

  @Get('/health')
  getHealth() {
    return {
      status: 'ok',
      uptime: process.uptime(),
      trackCount: this.trackRepository.getCount(),
      timestamp: new Date().toISOString(),
      serverTimeMs: Date.now(),
    };
  }
}
