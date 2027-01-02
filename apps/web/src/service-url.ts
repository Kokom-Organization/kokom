/** Docker/production serves APIs through the web origin, including shared URLs. */
export function serviceUrl(
  configured: string | undefined,
  fallback: string,
  production: boolean,
): string {
  const value = configured?.trim();
  if (!value) return fallback;
  if (production) {
    try {
      const hostname = new URL(value).hostname.toLowerCase();
      if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname === '[::1]' ||
        hostname === '0.0.0.0' ||
        /^127\./.test(hostname)
      )
        return fallback;
    } catch {
      return fallback;
    }
  }
  return value;
}
