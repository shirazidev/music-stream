import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { ShuffleService } from './shuffle.service.js';
import { PlaylistService } from './playlist.service.js';

@Module({
  imports: [StorageModule],
  providers: [ShuffleService, PlaylistService],
  exports: [PlaylistService],
})
export class PlaylistModule {}
