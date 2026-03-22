import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { ShuffleService } from './shuffle.service';
import { PlaylistService } from './playlist.service';

@Module({
  imports: [StorageModule],
  providers: [ShuffleService, PlaylistService],
  exports: [PlaylistService],
})
export class PlaylistModule {}
