import { Test, TestingModule } from '@nestjs/testing';
import { StreamController } from './stream.controller';
import { S3Service } from '../services/s3.service';
import { PlaylistService } from '../services/playlist.service';

describe('StreamController', () => {
  let controller: StreamController;
  let s3Service: Partial<S3Service>;
  let playlistService: Partial<PlaylistService>;

  const playbackState = {
    currentTrack: {
      key: 'music/track1.mp3',
      name: 'Track 1',
      size: 1024,
      lastModified: new Date('2024-01-01T00:00:00.000Z'),
      metadata: {
        artist: 'Artist 1',
        album: 'Album 1',
        durationMs: 120000,
      },
    },
    trackStartedAt: new Date('2024-01-01T00:00:00.000Z'),
    elapsedMs: 15000,
    durationMs: 120000,
    progress: 0.125,
  };

  beforeEach(async () => {
    s3Service = {
      getTracks: () => [],
      getTrackCount: () => 5,
      onModuleInit: async () => {},
    } as Partial<S3Service>;

    playlistService = {
      getCurrentTrack: () => null,
      getPlaybackState: jest.fn(() => ({
        currentTrack: null,
        trackStartedAt: new Date('2024-01-01T00:00:00.000Z'),
        elapsedMs: 0,
        durationMs: null,
        progress: null,
      })),
      getByteOffsetForElapsedMs: () => 0,
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StreamController],
      providers: [
        { provide: S3Service, useValue: s3Service },
        { provide: PlaylistService, useValue: playlistService },
      ],
    }).compile();

    controller = module.get<StreamController>(StreamController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getHealth', () => {
    it('should return health status', () => {
      const result = controller.getHealth();
      expect(result.status).toBe('ok');
      expect(result.trackCount).toBe(5);
      expect(result.timestamp).toBeDefined();
    });
  });

  describe('getCurrentTrack', () => {
    it('should return idle when no track is playing', () => {
      const result = controller.getCurrentTrack();
      expect(result.status).toBe('idle');
      expect(result.track).toBeNull();
    });

    it('should include metadata when a track is playing', () => {
      (playlistService.getPlaybackState as jest.Mock).mockReturnValue(playbackState);

      const result = controller.getCurrentTrack();

      expect(result.status).toBe('playing');
      expect(result.track).toMatchObject({
        key: 'music/track1.mp3',
        name: 'Track 1',
        metadata: {
          artist: 'Artist 1',
          album: 'Album 1',
          durationMs: 120000,
        },
      });
      expect(result.durationMs).toBe(120000);
      expect(result.elapsedMs).toBe(15000);
    });
  });

  describe('getPlaybackState', () => {
    it('should expose sync data and metadata for listeners', () => {
      (playlistService.getPlaybackState as jest.Mock).mockReturnValue(playbackState);

      const result = controller.getPlaybackState();

      expect(result.status).toBe('playing');
      expect(result.streamUrl).toContain('/stream?track=music%2Ftrack1.mp3');
      expect(result.track.metadata).toEqual(playbackState.currentTrack.metadata);
      expect(result.durationMs).toBe(120000);
      expect(result.elapsedMs).toBe(15000);
      expect(result.serverTime).toBeDefined();
    });
  });
});
