export interface S3Config {
  endpoint: string;
  region: string;
  bucketName: string;
  musicPrefix: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  originalBucketEnv?: string;
}
