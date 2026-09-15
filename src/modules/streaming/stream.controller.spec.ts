import { Test, TestingModule } from '@nestjs/testing';
import { PlaybackState, Track } from '../../domain/index.js';
import { PlaybackEngine } from '../playback/playback.engine.js';
import { AppConfigService } from '../../common/config/app-config.service.js';
import { MetadataService } from '../storage/metadata.service.js';
import { TrackRepository } from '../storage/track.repository.js';
import { StreamController } from './stream.controller.js';
import { StreamService } from './stream.service.js';

describe('StreamController', () => {
  let controller: StreamController;

  const currentTrack: Track = {
    key: 'music/track1.mp3',
    name: 'Track 1',
    size: 1024,
    lastModified: new Date('2024-01-01T00:00:00.000Z'),
    metadata: {
      title: 'Track 1',
      artist: 'Artist 1',
      album: 'Album 1',
      durationMs: 120000,
    },
  };

  const playbackState: PlaybackState = {
    currentTrack,
    trackStartedAt: new Date('2024-01-01T00:00:00.000Z'),
    elapsedMs: 15000,
    durationMs: 120000,
    progress: 0.125,
  };

  const playbackEngineMock = {
    getPlaybackState: jest.fn(async () => playbackState),
  };

  const streamServiceMock = {
    handleStreamRequest: jest.fn(),
    getListenersCount: jest.fn(() => 42),
  };

  const trackRepositoryMock = {
    getCount: jest.fn(() => 5),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [StreamController],
      providers: [
        { provide: PlaybackEngine, useValue: playbackEngineMock },
        { provide: StreamService, useValue: streamServiceMock },
        { provide: TrackRepository, useValue: trackRepositoryMock },
        { provide: MetadataService, useValue: { getCover: jest.fn() } },
        { provide: AppConfigService, useValue: { crossfadeMs: 6000 } },
      ],
    }).compile();

    controller = module.get(StreamController);
    jest.clearAllMocks();
    playbackEngineMock.getPlaybackState.mockResolvedValue(playbackState);
    trackRepositoryMock.getCount.mockReturnValue(5);
  });

  it('returns health status', () => {
    const result = controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.trackCount).toBe(5);
    expect(result.timestamp).toBeDefined();
    expect(result.serverTimeMs).toBeDefined();
  });

  it('returns idle when no track is active', async () => {
    playbackEngineMock.getPlaybackState.mockResolvedValueOnce({
      ...playbackState,
      currentTrack: null,
    });

    await expect(controller.getCurrentTrack()).resolves.toEqual({
      status: 'idle',
      track: null,
      listeners: 42,
    });
  });

  it('returns playback-state payload with sync metadata', async () => {
    const result = await controller.getPlaybackState();

    expect(result.status).toBe('playing');
    expect(result.streamUrl).toContain('/stream?track=music%2Ftrack1.mp3');
    expect(result.track.metadata.artist).toBe('Artist 1');
    expect(result.durationMs).toBe(120000);
    expect(result.elapsedMs).toBe(15000);
    expect(result.serverTimeMs).toBeDefined();
  });
});
