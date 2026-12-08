import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

/**
 * How long to wait for the provider: under the function's 10-second limit, so
 * the browser gets a 504 instead of the function being cut off.
 */
const UPSTREAM_TIMEOUT_MS = 8000;

/**
 * Sends `body` to the provider at `url` and returns the provider's status,
 * content type and body unchanged, e.g. a 429 stays a 429. A provider that
 * can't be reached or drops the connection gives 502, and one that hasn't
 * sent its whole reply within 8 seconds gives 504.
 *
 * On failure it logs only `method` and the kind of failure, e.g.
 * `upstream request failed getBalance timeout`, never the error text: that
 * may contain `url`, and so the provider's key.
 */
export async function forwardToUpstream(
  url: string,
  body: string,
  method: string,
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return {
      statusCode: response.status,
      headers: {
        'Content-Type':
          response.headers.get('content-type') ?? 'application/json',
      },
      // Inside the try: the timeout also covers reading the body, and a
      // provider can stall or drop the connection after its headers.
      body: await response.text(),
    };
  } catch (error) {
    const timedOut =
      error instanceof DOMException && error.name === 'TimeoutError';
    console.error(
      'upstream request failed',
      method,
      timedOut ? 'timeout' : 'network',
    );
    return { statusCode: timedOut ? 504 : 502, body: '' };
  }
}
