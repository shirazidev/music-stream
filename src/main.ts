import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import ejs from 'ejs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module.js';
import { AppConfigService } from './common/config/app-config.service.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // instrument: ObserveInstrument,
  });
  const config = app.get(AppConfigService);

  // `new URL(..., import.meta.url)` lets Vercel's file tracer bundle the
  // templates; `import.meta.dirname` is not statically traceable
  app.setBaseViewsDir(fileURLToPath(new URL('./views', import.meta.url)));
  // Register the engine explicitly: Express's dynamic require('ejs') is
  // invisible to serverless bundlers, so the package gets dropped otherwise
  app.engine('ejs', ejs.renderFile);
  app.setViewEngine('ejs');
  app.useStaticAssets(join(process.cwd(), 'public'));

  const port = config.port;
  await app.listen(port);
  logger.log(`Music stream server running on http://localhost:${port}`);
}
bootstrap();
