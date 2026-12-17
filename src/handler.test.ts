import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from './handler';

const UPSTREAM = 'https://rpc.example.test/?api-key=secret';
const SITE = 'https://seance-staging.example.test';

/** An API Gateway 2.0 event with only the fields the handler reads. */
function event(
  method: 'POST' | 'OPTIONS',
  { origin = SITE, body }: { origin?: string | null; body?: string } = {},
): APIGatewayProxyEventV2 {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the handler reads no other field
  return {
    headers: origin === null ? {} : { origin },
    body,
    isBase64Encoded: false,
    requestContext: { http: { method } },
  } as unknown as APIGatewayProxyEventV2;
}

const call = (method: string) =>
  JSON.stringify({ jsonrpc: '2.0', id: 7, method, params: [] });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('ALLOWED_ORIGINS', `${SITE}, https://other.example.test`);
  vi.stubEnv('ALLOW_LOCALHOST', 'true');
  vi.stubEnv('RPC_UPSTREAM_URL', UPSTREAM);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(
    new Response('{"jsonrpc":"2.0","id":7,"result":42}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('origin check', () => {
  it('answers a preflight from a listed origin with CORS headers', async () => {
    const result = await handler(event('OPTIONS'));
    expect(result.statusCode).toBe(204);
    expect(result.headers).toMatchObject({
      'Access-Control-Allow-Origin': SITE,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, solana-client',
    });
  });

  it.each([
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://localhost',
  ])('accepts %s when ALLOW_LOCALHOST is true', async (origin) => {
    const result = await handler(event('OPTIONS', { origin }));
    expect(result.statusCode).toBe(204);
  });

  it('refuses localhost when ALLOW_LOCALHOST is false', async () => {
    vi.stubEnv('ALLOW_LOCALHOST', 'false');
    const result = await handler(
      event('OPTIONS', { origin: 'http://localhost:5173' }),
    );
    expect(result.statusCode).toBe(403);
  });

  it.each([
    'https://evil.example.test',
    'https://localhost:5173',
    'http://localhost.evil.test',
    `${SITE}.evil.test`,
  ])('refuses %s without CORS headers or a provider call', async (origin) => {
    const result = await handler(
      event('POST', { origin, body: call('getBalance') }),
    );
    expect(result.statusCode).toBe(403);
    expect(result.headers).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a request without an Origin header', async () => {
    const result = await handler(
      event('POST', { origin: null, body: call('getBalance') }),
    );
    expect(result.statusCode).toBe(403);
  });
});

describe('forwarding', () => {
  it('forwards an allowed method to the provider and returns its reply', async () => {
    const body = call('getBalance');
    const result = await handler(event('POST', { body }));

    expect(fetchMock).toHaveBeenCalledWith(
      UPSTREAM,
      expect.objectContaining({ method: 'POST', body }),
    );
    expect(result.statusCode).toBe(200);
    expect(result.body).toBe('{"jsonrpc":"2.0","id":7,"result":42}');
    expect(result.headers).toMatchObject({
      'Access-Control-Allow-Origin': SITE,
      'Content-Type': 'application/json',
    });
  });

  it('forwards getAssetsByOwner with its named params untouched', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'getAssetsByOwner',
      params: {
        ownerAddress: '86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY',
        page: 1,
        limit: 12,
        options: { showCollectionMetadata: true },
      },
    });
    const result = await handler(event('POST', { body }));

    expect(fetchMock).toHaveBeenCalledWith(
      UPSTREAM,
      expect.objectContaining({ body }),
    );
    expect(result.statusCode).toBe(200);
  });

  it('forwards getTransaction for a row of the transaction list', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'getTransaction',
      params: [
        '5h6xBEauJ3PK6SWCZ1PGjBvj8vDdWG3KpwATGy1ARAXFSDwt8GFXM7W5Ncn16wmqokgpiKRLuS83KUxyZyv2sUYv',
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
      ],
    });
    const result = await handler(event('POST', { body }));

    expect(fetchMock).toHaveBeenCalledWith(
      UPSTREAM,
      expect.objectContaining({ body }),
    );
    expect(result.statusCode).toBe(200);
  });

  it('decodes a base64 body before forwarding it', async () => {
    const body = call('getBalance');
    await handler({
      ...event('POST'),
      body: Buffer.from(body).toString('base64'),
      isBase64Encoded: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      UPSTREAM,
      expect.objectContaining({ body }),
    );
  });

  it('passes the provider status through, e.g. 429', async () => {
    fetchMock.mockResolvedValue(new Response('rate limited', { status: 429 }));
    const result = await handler(event('POST', { body: call('getBalance') }));
    expect(result.statusCode).toBe(429);
  });

  it('answers 502 when the provider cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const result = await handler(event('POST', { body: call('getBalance') }));
    expect(result.statusCode).toBe(502);
  });

  it('answers 504 when the provider times out', async () => {
    fetchMock.mockRejectedValue(
      new DOMException('The operation timed out.', 'TimeoutError'),
    );
    const result = await handler(event('POST', { body: call('getBalance') }));
    expect(result.statusCode).toBe(504);
  });

  it.each([
    [
      '502 when the provider drops the connection mid-reply',
      new TypeError('terminated'),
      502,
    ],
    [
      '504 when the provider stalls mid-reply',
      new DOMException('The operation timed out.', 'TimeoutError'),
      504,
    ],
  ])('answers %s', async (_case, error, status) => {
    const stream = new ReadableStream({
      start: (controller) => controller.error(error),
    });
    fetchMock.mockResolvedValue(new Response(stream, { status: 200 }));
    const result = await handler(event('POST', { body: call('getBalance') }));
    expect(result.statusCode).toBe(status);
    expect(result.headers).toMatchObject({
      'Access-Control-Allow-Origin': SITE,
    });
  });

  it('forwards only the method it checked when a body repeats "method"', async () => {
    const body =
      '{"jsonrpc":"2.0","id":7,"method":"requestAirdrop","method":"getBalance","params":[]}';
    await handler(event('POST', { body }));
    expect(fetchMock).toHaveBeenCalledWith(
      UPSTREAM,
      expect.objectContaining({ body: call('getBalance') }),
    );
  });

  it('answers 503 when no provider URL is configured', async () => {
    vi.stubEnv('RPC_UPSTREAM_URL', '');
    const result = await handler(event('POST', { body: call('getBalance') }));
    expect(result.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('request checks', () => {
  it('answers an unlisted method with a JSON-RPC error and no provider call', async () => {
    const result = await handler(
      event('POST', { body: call('requestAirdrop') }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body ?? '')).toEqual({
      jsonrpc: '2.0',
      id: 7,
      error: {
        code: -32601,
        message: 'Method not allowed by the proxy: requestAirdrop',
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid JSON', '{', -32700],
    ['a batch', `[${call('getBalance')}]`, -32600],
    ['a call without a method', '{"jsonrpc":"2.0","id":1}', -32600],
  ])('answers %s with 400', async (_case, body, code) => {
    const result = await handler(event('POST', { body }));
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body ?? '')).toMatchObject({ error: { code } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
