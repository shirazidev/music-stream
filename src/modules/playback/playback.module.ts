import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { PlaylistModule } from '../playlist/playlist.module.js';
import { PlaybackEngine } from './playback.engine.js';

@Module({
  imports: [StorageModule, PlaylistModule],
  providers: [PlaybackEngine],
  exports: [PlaybackEngine],
})
export class PlaybackModule {}
