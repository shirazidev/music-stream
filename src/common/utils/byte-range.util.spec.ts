import { elapsedMsToByteOffset, parseByteRange } from './byte-range.util.js';

describe('byte-range util', () => {
  it('returns a full range when no header is present', () => {
    expect(parseByteRange(undefined, 100)).toEqual({
      start: 0,
      end: 99,
      chunkSize: 100,
      isPartial: false,
    });
  });

  it('parses a partial byte range', () => {
    expect(parseByteRange('bytes=10-19', 100)).toEqual({
      start: 10,
      end: 19,
      chunkSize: 10,
      isPartial: true,
    });
  });

  it('throws for an unsatisfiable range', () => {
    expect(() => parseByteRange('bytes=200-300', 100)).toThrow(RangeError);
  });

  it('maps elapsed time to a byte offset', () => {
    expect(elapsedMsToByteOffset(5000, 10000, 1000)).toBe(500);
  });
});
