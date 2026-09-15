import { PassThrough } from 'stream';
import { PlaybackEngine } from '../playback/playback.engine.js';
import { TrackRepository } from '../storage/track.repository.js';
import { StreamService } from './stream.service.js';

describe('StreamService', () => {
  const track = {
    key: 'music/test-track.mp3',
    name: 'Test Track',
    size: 1024,
    lastModified: new Date('2024-01-01T00:00:00.000Z'),
    metadata: {
      title: 'Test Track',
      artist: 'Test Artist',
      album: 'Test Album',
      durationMs: 60_000,
    },
  };

  const playbackState = {
    currentTrack: track,
    previousTrack: null,
    nextTrack: null,
    trackStartedAt: new Date('2024-01-01T00:00:00.000Z'),
    elapsedMs: 1_000,
    durationMs: 60_000,
    progress: 0.02,
  };

  const playbackEngineMock = {
    getPlaybackState: jest.fn(async () => playbackState),
    skipToNext: jest.fn(async () => undefined),
  } as unknown as PlaybackEngine;

  const trackRepositoryMock = {
    openStream: jest.fn(async () => new PassThrough()),
  } as unknown as TrackRepository;

  function createRequest(clientId?: string) {
    const req = new PassThrough() as PassThrough & {
      headers: Record<string, string | undefined>;
      query: Record<string, string | undefined>;
      ip: string;
      socket: { remoteAddress: string };
      get: (header: string) => string | undefined;
    };

    req.headers = {};
    req.query = clientId ? { clientId } : {};
    req.ip = '127.0.0.1';
    req.socket = { remoteAddress: '127.0.0.1' };
    req.get = (header: string) => {
      if (header.toLowerCase() === 'user-agent') {
        return 'jest-agent';
      }
      return undefined;
    };

    return req;
  }

  function createResponse() {
    const res = new PassThrough() as PassThrough & {
      writeHead: jest.Mock;
      end: jest.Mock;
      status: jest.Mock;
      json: jest.Mock;
      set: jest.Mock;
    };

    let isEnded = false;
    Object.defineProperty(res, 'writableEnded', {
      get: () => isEnded,
      configurable: true,
    });
    res.writeHead = jest.fn();
    res.status = jest.fn(() => res);
    res.json = jest.fn(() => res);
    res.set = jest.fn(() => res);
    res.end = jest.fn(() => {
      isEnded = true;
      return res;
    });

    return res;
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('counts unique listener sessions instead of raw requests', async () => {
    const service = new StreamService(playbackEngineMock, trackRepositoryMock);

    const firstRequest = createRequest('listener-a');
    const firstResponse = createResponse();
    await service.handleStreamRequest(
      firstRequest as never,
      firstResponse as never,
    );
    expect(service.getListenersCount()).toBe(1);

    const secondRequestSameClient = createRequest('listener-a');
    const secondResponseSameClient = createResponse();
    await service.handleStreamRequest(
      secondRequestSameClient as never,
      secondResponseSameClient as never,
    );
    expect(service.getListenersCount()).toBe(1);

    const thirdRequestOtherClient = createRequest('listener-b');
    const thirdResponseOtherClient = createResponse();
    await service.handleStreamRequest(
      thirdRequestOtherClient as never,
      thirdResponseOtherClient as never,
    );
    expect(service.getListenersCount()).toBe(2);

    firstRequest.emit('close');
    expect(service.getListenersCount()).toBe(2);

    firstResponse.emit('close');
    expect(service.getListenersCount()).toBe(2);

    secondResponseSameClient.emit('close');
    expect(service.getListenersCount()).toBe(1);

    thirdResponseOtherClient.emit('close');
    expect(service.getListenersCount()).toBe(0);
  });

  it('does not drop a listener when the request closes before the response stream', async () => {
    const service = new StreamService(playbackEngineMock, trackRepositoryMock);

    const request = createRequest('listener-a');
    const response = createResponse();

    await service.handleStreamRequest(request as never, response as never);
    expect(service.getListenersCount()).toBe(1);

    request.emit('close');
    expect(service.getListenersCount()).toBe(1);

    response.emit('close');
    expect(service.getListenersCount()).toBe(0);
  });
});
