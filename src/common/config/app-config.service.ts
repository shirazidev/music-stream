import { Injectable } from '@nestjs/common';
import dotenv from 'dotenv';
import { tmpdir } from 'os';
import { join } from 'path';
import type { S3Config } from './s3.config.js';

dotenv.config();

@Injectable()
export class AppConfigService {
  get port(): number {
    return Number(process.env.PORT ?? 3000);
  }

  /** Overlap between consecutive tracks; `CROSSFADE_SECONDS=0` disables mixing */
  get crossfadeMs(): number {
    const seconds = Number(process.env.CROSSFADE_SECONDS ?? 6);
    return Number.isFinite(seconds) && seconds > 0
      ? Math.round(Math.min(seconds, 15) * 1000)
      : 0;
  }

  /** Writable cache location; serverless bundles are read-only except the temp dir */
  get cacheDir(): string {
    if (process.env.CACHE_DIR) return process.env.CACHE_DIR;
    return process.env.VERCEL
      ? join(tmpdir(), 'music-stream-cache')
      : join(process.cwd(), '.cache');
  }

  get s3(): S3Config {
    return {
      endpoint: process.env.S3_ENDPOINT ?? '',
      region: process.env.AWS_REGION || 'us-east-1',
      bucketName: process.env.S3_BUCKET_NAME || 'ftp-root',
      musicPrefix: process.env.S3_MUSIC_PREFIX ?? 'music/',
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
      accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? '',
      originalBucketEnv: process.env.S3_BUCKET_NAME || '',
    } as any;
  }
}
