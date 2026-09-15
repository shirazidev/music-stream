import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config/config.module';
import { StorageModule } from './modules/storage/storage.module';
import { PlaylistModule } from './modules/playlist/playlist.module';
import { PlaybackModule } from './modules/playback/playback.module';
import { StreamingModule } from './modules/streaming/streaming.module';
// import { createObserveModule } from '@nestjs/observe';

// export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    AppConfigModule,
    StorageModule,
    PlaylistModule,
    PlaybackModule,
    StreamingModule,
    // ObserveModule.forRoot({
    //   appKey: process.env.OBSERVE_APP_KEY,
    //   appSecret: process.env.OBSERVE_APP_SECRET,
    //   serviceId: 'music-stream',
    // }),
  ],
})
export class AppModule {}
