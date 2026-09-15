import { Test, TestingModule } from '@nestjs/testing';
import { Track } from '../../domain/index.js';
import { TrackRepository } from '../storage/track.repository.js';
import { PlaylistService } from './playlist.service.js';
import { ShuffleService } from './shuffle.service.js';

describe('PlaylistService', () => {
  let service: PlaylistService;

  const mockTracks: Track[] = [
    {
      key: 'music/track1.mp3',
      name: 'Track 1',
      size: 1000,
      lastModified: new Date(),
      metadata: {
        title: 'Track 1',
        artist: null,
        album: null,
        durationMs: null,
      },
    },
    {
      key: 'music/track2.mp3',
      name: 'Track 2',
      size: 2000,
      lastModified: new Date(),
      metadata: {
        title: 'Track 2',
        artist: null,
        album: null,
        durationMs: null,
      },
    },
    {
      key: 'music/track3.mp3',
      name: 'Track 3',
      size: 3000,
      lastModified: new Date(),
      metadata: {
        title: 'Track 3',
        artist: null,
        album: null,
        durationMs: null,
      },
    },
  ];

  const trackRepositoryMock = {
    getAll: jest.fn(() => mockTracks),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlaylistService,
        ShuffleService,
        { provide: TrackRepository, useValue: trackRepositoryMock },
      ],
    }).compile();

    service = module.get(PlaylistService);
    jest.clearAllMocks();
  });

  it('returns a current track on first access', () => {
    const track = service.getCurrentTrack();

    expect(track).not.toBeNull();
    expect(mockTracks.map((item) => item.key)).toContain(track!.key);
  });

  it('advances through the queue without immediate repeats', () => {
    const played: string[] = [];

    for (let index = 0; index < 10; index += 1) {
      const track = service.getNextTrack();
      expect(track).not.toBeNull();
      played.push(track!.key);
    }

    for (let index = 1; index < played.length; index += 1) {
      expect(played[index]).not.toBe(played[index - 1]);
    }
  });

  it('returns null when the repository is empty', () => {
    trackRepositoryMock.getAll.mockReturnValueOnce([]);

    expect(service.getNextTrack()).toBeNull();
  });
});
