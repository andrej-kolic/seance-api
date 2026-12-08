/**
 * Which browser origins may call the proxy, from the stage's environment:
 * `ALLOWED_ORIGINS` lists exact origins, comma-separated, and
 * `ALLOW_LOCALHOST=true` also accepts `http://localhost` and
 * `http://127.0.0.1` on any port. Why the function checks this and not API
 * Gateway: its CORS settings take only exact origins, `*` or `http://*`.
 */
export type OriginPolicy = {
  origins: ReadonlySet<string>;
  allowLocalhost: boolean;
};

const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/**
 * The policy in `env`, e.g. `{ ALLOWED_ORIGINS: 'https://a.test, https://b.test',
 * ALLOW_LOCALHOST: 'true' }` → both origins plus localhost. Missing values
 * allow nothing.
 */
export function readOriginPolicy(
  env: Record<string, string | undefined>,
): OriginPolicy {
  const origins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
  return {
    origins: new Set(origins),
    allowLocalhost: env.ALLOW_LOCALHOST === 'true',
  };
}

/**
 * Whether a page at `origin` may call the proxy, e.g.
 * `http://localhost:5173` → true only when `allowLocalhost` is set. A request
 * without an `Origin` header, which no browser sends to another site, is
 * refused too.
 */
export function isAllowedOrigin(
  policy: OriginPolicy,
  origin: string | undefined,
): origin is string {
  if (origin === undefined) return false;
  if (policy.origins.has(origin)) return true;
  return policy.allowLocalhost && LOCALHOST_ORIGIN.test(origin);
}

/**
 * The CORS headers for a request from `origin`, which must already be
 * allowed. `Vary: Origin` keeps a cache from serving one origin's reply to
 * another.
 */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  };
}

/**
 * The extra headers of a preflight reply: the browser may then send `POST`
 * with the headers `@solana/kit` sets, and remembers the answer for a day.
 */
export const PREFLIGHT_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, solana-client',
  'Access-Control-Max-Age': '86400',
};
