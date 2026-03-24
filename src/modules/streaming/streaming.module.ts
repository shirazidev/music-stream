import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { PlaybackModule } from '../playback/playback.module';
import { StreamService } from './stream.service';
import { StreamController } from './stream.controller';
import { ListenersGateway } from './listeners.gateway';

@Module({
  imports: [StorageModule, PlaybackModule],
  providers: [StreamService, ListenersGateway],
  controllers: [StreamController],
})
export class StreamingModule {}
