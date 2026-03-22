import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../common/config/config.module';
import { S3ClientProvider } from './s3-client.provider';
import { DurationCacheService } from './duration-cache.service';
import { TrackRepository } from './track.repository';

@Module({
  imports: [AppConfigModule],
  providers: [S3ClientProvider, DurationCacheService, TrackRepository],
  exports: [TrackRepository],
})
export class StorageModule {}
