import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';

const s3 = new S3Client({
  endpoint: 'https://c195166.parspack.net',
  region: 'us-east-1',
  credentials: {
      accessKeyId: '1AmJxbfUKDA9115b',
      secretAccessKey: 'zZvIvGpQtCqzqeFRgmJrrPOmQta1uhex',
  },
  forcePathStyle: true
});

s3.middlewareStack.add(
  (next) => async (args) => {
    const req = args.request as any;
    console.log("Original path:", req.path);
    if (req.path.startsWith('/ftp-root/')) {
        req.path = req.path.replace(/^\/ftp-root\//, '/');
    } else if (req.path === '/ftp-root') {
        req.path = '/';
    }
    console.log("Modified path:", req.path);
    return next(args);
  },
  { step: 'build', name: 'stripFTPBucket' }
);

async function run() {
  try {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: 'ftp-root', Prefix: '' }));
    console.log("Success!");
  } catch(e: any) {
    console.log("Error:", e.message || e);
  }
}
run();