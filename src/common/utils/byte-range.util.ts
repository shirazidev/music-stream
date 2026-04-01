export interface ByteRange {
  start: number;
  end: number;
  chunkSize: number;
  isPartial: boolean;
}

/**
 * Parse an HTTP Range header against a known file size.
 * Returns null when the Range header is absent (full-file request).
 * Throws a RangeError when the requested range is unsatisfiable.
 */
export function parseByteRange(
  rangeHeader: string | undefined,
  fileSize: number,
): ByteRange {
  if (!rangeHeader) {
    return {
      start: 0,
      end: fileSize - 1,
      chunkSize: fileSize,
      isPartial: false,
    };
  }

  const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);

  if (!match) {
    return {
      start: 0,
      end: fileSize - 1,
      chunkSize: fileSize,
      isPartial: false,
    };
  }

  const start = parseInt(match[1], 10);
  const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;

  if (start >= fileSize || end >= fileSize) {
    throw new RangeError(
      `Range ${start}-${end} is not satisfiable for size ${fileSize}`,
    );
  }

  return {
    start,
    end,
    chunkSize: end - start + 1,
    isPartial: true,
  };
}

/**
 * Estimate a byte offset from an elapsed-time ratio and file size.
 */
export function elapsedMsToByteOffset(
  elapsedMs: number,
  durationMs: number,
  fileSize: number,
): number {
  if (durationMs <= 0) return 0;
  const ratio = Math.min(Math.max(elapsedMs / durationMs, 0), 0.999);
  return Math.floor(fileSize * ratio);
}
