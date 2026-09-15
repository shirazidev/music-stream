import { Module } from '@nestjs/common';
import { AppConfigModule } from './common/config/config.module.js';
import { StorageModule } from './modules/storage/storage.module.js';
import { PlaylistModule } from './modules/playlist/playlist.module.js';
import { PlaybackModule } from './modules/playback/playback.module.js';
import { StreamingModule } from './modules/streaming/streaming.module.js';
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
