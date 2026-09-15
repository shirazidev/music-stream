import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { PlaybackModule } from '../playback/playback.module.js';
import { StreamService } from './stream.service.js';
import { StreamController } from './stream.controller.js';
import { ListenersGateway } from './listeners.gateway.js';

@Module({
  imports: [StorageModule, PlaybackModule],
  providers: [StreamService, ListenersGateway],
  controllers: [StreamController],
})
export class StreamingModule {}
