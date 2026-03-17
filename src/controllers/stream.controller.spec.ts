import { Test, TestingModule } from '@nestjs/testing';
import { StreamController } from './stream.controller';
import { S3Service } from '../services/s3.service';
import { PlaylistService } from '../services/playlist.service';

describe('StreamController', () => {
  let controller: StreamController;
  let s3Service: Partial<S3Service>;
  let playlistService: PlaylistService;

  beforeEach(async () => {
    s3Service = {
      getTracks: () => [],
      getTrackCount: () => 5,
      onModuleInit: async () => {},
    } as Partial<S3Service>;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StreamController],
      providers: [
        { provide: S3Service, useValue: s3Service },
        PlaylistService,
      ],
    }).compile();

    controller = module.get<StreamController>(StreamController);
    playlistService = module.get<PlaylistService>(PlaylistService);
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
  });
});
