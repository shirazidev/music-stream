import { Module } from '@nestjs/common';
import { StreamController } from './controllers/stream.controller';
import { S3Service } from './services/s3.service';
import { PlaylistService } from './services/playlist.service';

@Module({
  imports: [],
  controllers: [StreamController],
  providers: [S3Service, PlaylistService],
})
export class AppModule {}
