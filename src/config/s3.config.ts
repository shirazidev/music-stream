import { S3Client } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';

dotenv.config();

export const s3Config = {
  endpoint: process.env.S3_ENDPOINT || '',
  region: process.env.AWS_REGION || 'us-east-1',
  bucketName: process.env.S3_BUCKET_NAME || '',
  musicPrefix: process.env.S3_MUSIC_PREFIX || 'music/',
};

const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === 'true';

export const s3Client = new S3Client({
  region: s3Config.region,
  endpoint: s3Config.endpoint || undefined,
  forcePathStyle,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});
