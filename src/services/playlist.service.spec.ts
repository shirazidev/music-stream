import { Test, TestingModule } from '@nestjs/testing';
import { PlaylistService } from './playlist.service';
import { S3Service } from './s3.service';

describe('PlaylistService', () => {
  let service: PlaylistService;
  let s3Service: Partial<S3Service>;

  const mockTracks = [
    { key: 'music/track1.mp3', name: 'Track 1', size: 1000, lastModified: new Date() },
    { key: 'music/track2.mp3', name: 'Track 2', size: 2000, lastModified: new Date() },
    { key: 'music/track3.mp3', name: 'Track 3', size: 3000, lastModified: new Date() },
  ];

  beforeEach(async () => {
    s3Service = {
      getTracks: () => mockTracks,
      getTrackCount: () => mockTracks.length,
    } as Partial<S3Service>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlaylistService,
        { provide: S3Service, useValue: s3Service },
      ],
    }).compile();

    service = module.get<PlaylistService>(PlaylistService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should auto-start playback when current track is requested', () => {
    const track = service.getCurrentTrack();
    expect(track).not.toBeNull();
    expect(mockTracks.map((item) => item.key)).toContain(track!.key);
  });

  it('should return a track from getNextTrack', () => {
    const track = service.getNextTrack();
    expect(track).not.toBeNull();
    expect(mockTracks.map((t) => t.key)).toContain(track!.key);
  });

  it('should set current track after getNextTrack', () => {
    service.getNextTrack();
    expect(service.getCurrentTrack()).not.toBeNull();
  });

  it('should cycle through all tracks without repeating consecutively', () => {
    const played: string[] = [];
    for (let i = 0; i < 10; i++) {
      const track = service.getNextTrack();
      expect(track).not.toBeNull();
      played.push(track!.key);
    }

    for (let i = 1; i < played.length; i++) {
      if (played[i] === played[i - 1]) {
        fail('Consecutive tracks should not be the same');
      }
    }
  });

  it('should return null when no tracks are available', () => {
    (s3Service as any).getTracks = () => [];
    expect(service.getNextTrack()).toBeNull();
  });
});
