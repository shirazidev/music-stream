import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { StreamController } from './../src/controllers/stream.controller';
import { S3Service } from './../src/services/s3.service';
import { PlaylistService } from './../src/services/playlist.service';

describe('StreamController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const mockS3Service = {
      getTracks: () => [],
      getTrackCount: () => 0,
      onModuleInit: async () => {},
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [StreamController],
      providers: [
        { provide: S3Service, useValue: mockS3Service },
        PlaylistService,
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer()).get('/health').expect(200);
  });

  it('/current-track (GET)', () => {
    return request(app.getHttpServer()).get('/current-track').expect(200);
  });
});
