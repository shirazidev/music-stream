import { Provider } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { AppConfigService } from '../../common/config/app-config.service.js';

export const S3_CLIENT = 'S3_CLIENT';

export const S3ClientProvider: Provider = {
  provide: S3_CLIENT,
  inject: [AppConfigService],
  useFactory: (config: AppConfigService): S3Client => {
    const s3 = config.s3;

    const client = new S3Client({
      region: s3.region || 'us-east-1',
      endpoint: s3.endpoint || undefined,
      forcePathStyle: s3.forcePathStyle,
      credentials: {
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
      },
    });

    // If there's no actual bucket name provided in the env, we strip the dummy bucket out of the HTTP request path
    // so it queries the S3 proxy directly at the root.
    if ((s3 as any).originalBucketEnv === '') {
      client.middlewareStack.add(
        (next) => async (args) => {
          if (
            args.request &&
            typeof args.request === 'object' &&
            'path' in args.request
          ) {
            const req = args.request as any;

            // Remove the /ftp-root dummy bucket injection from the path
            if (typeof req.path === 'string') {
              req.path = req.path.replace(/^\/ftp-root(?=\/|\?|$)/, '');

              // Ensure we keep a valid absolute path after stripping.
              if (!req.path || req.path === '') {
                req.path = '/';
              } else if (!req.path.startsWith('/')) {
                req.path = `/${req.path}`;
              }
            }
          }
          return next(args);
        },
        { step: 'build', name: 'stripDummyBucketForFtp' },
      );
    }

    return client;
  },
};
