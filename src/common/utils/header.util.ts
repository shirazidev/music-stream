/**
 * Strip non-ASCII-printable characters from a header value.
 * Returns null when nothing safe remains after sanitization.
 */
export function sanitizeHeaderValue(value: string): string | null {
  const sanitized = value.replace(/[^\x20-\x7E]/g, '');
  return sanitized.trim().length > 0 ? sanitized : null;
}
