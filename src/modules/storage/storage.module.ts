import { Module } from '@nestjs/common';
import { AppConfigModule } from '../../common/config/config.module.js';
import { S3ClientProvider } from './s3-client.provider.js';
import { DurationCacheService } from './duration-cache.service.js';
import { MetadataService } from './metadata.service.js';
import { TrackRepository } from './track.repository.js';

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
