/**
 * JSON-RPC helpers for the proxy: `parseCall` checks that a request body holds
 * one call, and `errorReply` builds the reply the proxy sends when it won't
 * forward that call.
 */

import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

/** The JSON-RPC 2.0 error codes the proxy answers with. */
export const JSON_RPC_ERROR = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
} as const;

export type JsonRpcErrorCode =
  (typeof JSON_RPC_ERROR)[keyof typeof JSON_RPC_ERROR];

export type JsonRpcId = string | number | null;

/** The two fields of a call the proxy checks, e.g. `{ id: 1, method: 'getBalance' }`. */
export type JsonRpcCall = { id: JsonRpcId; method: string };

export type ParsedCall =
  | { ok: true; call: JsonRpcCall; body: string }
  | { ok: false; code: JsonRpcErrorCode; message: string };

/**
 * Reads the one call in `body`, e.g.
 * `{"jsonrpc":"2.0","id":1,"method":"getBalance","params":[…]}` →
 * `{ ok: true, call: { id: 1, method: 'getBalance' }, body: '{"jsonrpc":…}' }`.
 * A body that isn't JSON, is a batch (`[…]`) or has no method gives
 * `ok: false` with the error to send back.
 *
 * `body` is the call serialized again, and it is what the proxy forwards: with
 * a duplicate key such as two `"method"`s, `JSON.parse` keeps the last one,
 * and a provider that kept the first would run a method the proxy never
 * checked. No allowed method takes a number large enough to lose precision.
 */
export function parseCall(body: string): ParsedCall {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return {
      ok: false,
      code: JSON_RPC_ERROR.parseError,
      message: 'Parse error',
    };
  }

  // Batches are refused: @solana/kit sends one call per request, and one call
  // per request keeps API Gateway's throttling a limit on provider calls.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      code: JSON_RPC_ERROR.invalidRequest,
      message: 'Invalid request: send one JSON-RPC call, not a batch',
    };
  }

  const { id, method } = parsed as { id?: unknown; method?: unknown };
  if (typeof method !== 'string') {
    return {
      ok: false,
      code: JSON_RPC_ERROR.invalidRequest,
      message: 'Invalid request: no method',
    };
  }
  const validId = typeof id === 'string' || typeof id === 'number' ? id : null;
  return {
    ok: true,
    call: { id: validId, method },
    body: JSON.stringify(parsed),
  };
}

/**
 * Builds a JSON-RPC error reply with HTTP status `statusCode`, e.g. `errorReply(200,
 * 1, -32601, 'Method not found')` → body
 * `{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}`.
 */
export function errorReply(
  statusCode: number,
  id: JsonRpcId,
  code: JsonRpcErrorCode,
  message: string,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }),
  };
}
