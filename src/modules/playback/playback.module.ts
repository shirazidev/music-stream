import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { PlaylistModule } from '../playlist/playlist.module';
import { PlaybackEngine } from './playback.engine';

@Module({
  imports: [StorageModule, PlaylistModule],
  providers: [PlaybackEngine],
  exports: [PlaybackEngine],
})
export class PlaybackModule {}
