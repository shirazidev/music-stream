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
async function run() {
  try {
    const res = await s3.send(new ListObjectsV2Command({ Bucket: ' ' }));
    console.log("Success with space bucket!", res);
  } catch(e) {
    console.log("Empty bucket error:", e);
  }
}
run();
