import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { PlaybackModule } from '../playback/playback.module';
import { StreamService } from './stream.service';
import { StreamController } from './stream.controller';

@Module({
  imports: [StorageModule, PlaybackModule],
  providers: [StreamService],
  controllers: [StreamController],
})
export class StreamingModule {}
