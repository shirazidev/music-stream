import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfigService } from '../../common/config/app-config.service.js';

/**
 * Lightweight persistent cache for track durations so that we never
 * re-download and parse an MP3 whose duration we already know.
 */
@Injectable()
export class DurationCacheService {
  private readonly logger = new Logger(DurationCacheService.name);
  private readonly cacheFile: string;
  private cache: Record<string, number> = {};

  constructor(config: AppConfigService) {
    this.cacheFile = path.join(config.cacheDir, 'duration-cache.json');
  }

  load(): void {
    try {
      if (fs.existsSync(this.cacheFile)) {
        const raw = fs.readFileSync(this.cacheFile, 'utf8');
        this.cache = JSON.parse(raw) as Record<string, number>;
        this.logger.log(
          `Duration cache loaded (${Object.keys(this.cache).length} entries)`,
        );
      }
    } catch {
      this.logger.warn('Could not read duration cache — starting fresh');
      this.cache = {};
    }
  }

  get(key: string): number | undefined {
    return this.cache[key];
  }

  set(key: string, durationMs: number): void {
    this.cache[key] = durationMs;
    this.persist();
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache, null, 2));
    } catch {
      this.logger.warn('Could not persist duration cache');
    }
  }
}
