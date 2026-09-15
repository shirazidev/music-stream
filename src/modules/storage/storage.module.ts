import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../common/config/config.module';
import { S3ClientProvider } from './s3-client.provider';
import { DurationCacheService } from './duration-cache.service';
import { MetadataService } from './metadata.service';
import { TrackRepository } from './track.repository';

@Module({
  imports: [AppConfigModule],
  providers: [
    S3ClientProvider,
    DurationCacheService,
    MetadataService,
    TrackRepository,
  ],
  exports: [TrackRepository, MetadataService],
})
export class StorageModule {}
