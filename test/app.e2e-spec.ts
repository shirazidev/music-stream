import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { StreamController } from '../src/modules/streaming/stream.controller.js';
import { PlaybackEngine } from '../src/modules/playback/playback.engine.js';
import { TrackRepository } from '../src/modules/storage/track.repository.js';
import { StreamService } from '../src/modules/streaming/stream.service.js';

describe('StreamController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [StreamController],
      providers: [
        {
          provide: PlaybackEngine,
          useValue: {
            getPlaybackState: jest.fn(async () => ({
              currentTrack: null,
              trackStartedAt: new Date('2024-01-01T00:00:00.000Z'),
              elapsedMs: 0,
              durationMs: null,
              progress: null,
            })),
          },
        },
        {
          provide: TrackRepository,
          useValue: {
            getCount: jest.fn(() => 0),
          },
        },
        {
          provide: StreamService,
          useValue: {
            handleStreamRequest: jest.fn(async (_req, res) => {
              res
                .status(503)
                .json({ status: 'idle', message: 'No tracks available' });
            }),
          },
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer()).get('/health').expect(200);
  });

  it('/current-track (GET)', () => {
    return request(app.getHttpServer())
      .get('/current-track')
      .expect(200)
      .expect({ status: 'idle', track: null });
  });

  it('/stream (GET)', () => {
    return request(app.getHttpServer())
      .get('/stream')
      .expect(503)
      .expect({ status: 'idle', message: 'No tracks available' });
  });
});
