import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import pkg from '../../../package.json' with { type: 'json' };

const { version } = pkg;
import { AppConfigService } from '../../common/config/app-config.service.js';
import { PlaybackEngine } from '../playback/playback.engine.js';
import { MetadataService } from '../storage/metadata.service.js';
import { TrackRepository } from '../storage/track.repository.js';
import { StreamService } from './stream.service.js';

@Controller()
export class StreamController {
  constructor(
    private readonly streamService: StreamService,
    private readonly playbackEngine: PlaybackEngine,
    private readonly trackRepository: TrackRepository,
    private readonly metadataService: MetadataService,
    private readonly config: AppConfigService,
  ) {}

  private getPlaylist(queryP: unknown): string {
    const playlists = this.trackRepository.getPlaylists();
    const defaultPlay = playlists.length > 0 ? playlists[0] : 'default';
    if (typeof queryP === 'string' && playlists.includes(queryP)) {
      return queryP;
    }
    return defaultPlay;
  }

  @Get('/')
  async getHomePage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const p = this.getPlaylist(req.query.p);
    const state = await this.playbackEngine.getPlaybackState(p);
    res.render('index', {
      playlists: this.trackRepository.getPlaylists(),
      currentPlaylist: p,
      currentTrack: state.currentTrack?.name ?? null,
      previousTrack: state.previousTrack?.name ?? null,
      nextTrack: state.nextTrack?.name ?? null,
      trackCount: this.trackRepository.getCount(),
      listenersCount: this.streamService.getListenersCount(),
      version,
    });
  }

  @Get('/embed/player')
  getEmbedPlayer(@Req() req: Request, @Res() res: Response): void {
    const p = this.getPlaylist(req.query.p);
    res.render('embed/player', {
      playlists: this.trackRepository.getPlaylists(),
      currentPlaylist: p,
      currentTrack: null,
      previousTrack: null,
      nextTrack: null,
      trackCount: this.trackRepository.getCount(),
      listenersCount: this.streamService.getListenersCount(),
      version,
    });
  }

  @Get('/stream')
  async stream(@Req() req: Request, @Res() res: Response): Promise<void> {
    const p = this.getPlaylist(req.query.p);
    await this.streamService.handleStreamRequest(req, res, p);
  }

  @Get('/current-track')
  async getCurrentTrack(@Req() req: Request) {
    const p = this.getPlaylist(req.query.p);
    const state = await this.playbackEngine.getPlaybackState(p);

    if (!state.currentTrack) {
      return {
        status: 'idle',
        track: null,
        listeners: this.streamService.getListenersCount(),
      };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt?.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      crossfadeMs: this.config.crossfadeMs,
      mixOutMs: state.mixOutMs ?? 0,
      nextTrackInMs: state.nextTrackInMs ?? null,
      track: state.currentTrack,
      previousTrack: state.previousTrack,
      nextTrack: state.nextTrack,
      listeners: this.streamService.getListenersCount(),
    };
  }

  @Get('/playback-state')
  async getPlaybackState(@Req() req: Request) {
    const p = this.getPlaylist(req.query.p);
    const state = await this.playbackEngine.getPlaybackState(p);

    if (!state.currentTrack) {
      return {
        status: 'idle',
        track: null,
        listeners: this.streamService.getListenersCount(),
      };
    }

    return {
      status: 'playing',
      serverTimeMs: Date.now(),
      startedAt: state.trackStartedAt?.toISOString(),
      elapsedMs: state.elapsedMs,
      durationMs: state.durationMs,
      progress: state.progress,
      crossfadeMs: this.config.crossfadeMs,
      mixOutMs: state.mixOutMs ?? 0,
      nextTrackInMs: state.nextTrackInMs ?? null,
      streamUrl: `/stream?p=${encodeURIComponent(p)}&track=${encodeURIComponent(state.currentTrack.key)}`,
      track: state.currentTrack,
      previousTrack: state.previousTrack,
      nextTrack: state.nextTrack,
      listeners: this.streamService.getListenersCount(),
    };
  }

  @Get('/covers/:id')
  getCover(@Param('id') id: string, @Res() res: Response): void {
    const cover = this.metadataService.getCover(id);
    if (!cover) {
      throw new NotFoundException();
    }

    res.sendFile(cover.filePath, {
      // The cache lives in `.cache/`, which `send` rejects by default
      dotfiles: 'allow',
      headers: {
        'Content-Type': cover.mime,
        'Cache-Control': 'public, max-age=604800, immutable',
      },
    });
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
