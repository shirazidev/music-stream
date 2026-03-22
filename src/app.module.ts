import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config/config.module';
import { StorageModule } from './modules/storage/storage.module';
import { PlaylistModule } from './modules/playlist/playlist.module';
import { PlaybackModule } from './modules/playback/playback.module';
import { StreamingModule } from './modules/streaming/streaming.module';

@Module({
  imports: [
    AppConfigModule,
    StorageModule,
    PlaylistModule,
    PlaybackModule,
    StreamingModule,
  ],
})
export class AppModule {}
