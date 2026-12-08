/**
 * The RPC proxy: a Lambda function behind API Gateway's `POST /` and
 * `OPTIONS /` routes. It forwards Séance's JSON-RPC calls to the provider URL
 * in `RPC_UPSTREAM_URL`, which carries the provider's key, so the key never
 * reaches the browser.
 */

import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import {
  corsHeaders,
  isAllowedOrigin,
  PREFLIGHT_HEADERS,
  readOriginPolicy,
} from './cors';
import { errorReply, JSON_RPC_ERROR, parseCall } from './json-rpc';
import { isAllowedMethod } from './methods';
import { forwardToUpstream } from './upstream';

type Result = APIGatewayProxyStructuredResultV2;

/**
 * Answers one API Gateway request (payload format 2.0). A request from a site
 * not in `ALLOWED_ORIGINS` gets 403. From an allowed site, a preflight gets
 * 204 and a `POST` of
 * `{"jsonrpc":"2.0","id":1,"method":"getBalance","params":[…]}` gets the
 * provider's reply, both with CORS headers.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<Result> {
  const origin = event.headers.origin;
  if (!isAllowedOrigin(readOriginPolicy(process.env), origin)) {
    return { statusCode: 403, body: '' };
  }

  const reply: Result =
    event.requestContext.http.method === 'OPTIONS'
      ? { statusCode: 204, headers: PREFLIGHT_HEADERS }
      : await answerCall(readBody(event));

  return { ...reply, headers: { ...reply.headers, ...corsHeaders(origin) } };
}

/**
 * Answers a `POST`. A malformed body gets 400. A method not in `methods.ts`
 * gets a JSON-RPC "Method not found" error. Without `RPC_UPSTREAM_URL` the
 * reply is 503. Any other call goes to the provider, and its reply is passed
 * back.
 */
async function answerCall(body: string): Promise<Result> {
  const parsed = parseCall(body);
  if (!parsed.ok) {
    return errorReply(400, null, parsed.code, parsed.message);
  }

  const { id, method } = parsed.call;
  if (!isAllowedMethod(method)) {
    // HTTP 200, like a provider's own JSON-RPC errors, so @solana/kit shows
    // the message instead of reporting a network failure.
    return errorReply(
      200,
      id,
      JSON_RPC_ERROR.methodNotFound,
      `Method not allowed by the proxy: ${method}`,
    );
  }

  const upstreamUrl = process.env.RPC_UPSTREAM_URL;
  if (!upstreamUrl) {
    return { statusCode: 503, body: '' };
  }
  return forwardToUpstream(upstreamUrl, parsed.body, method);
}

/** The request body as text: API Gateway base64-encodes bodies it doesn't treat as text. */
function readBody(event: APIGatewayProxyEventV2): string {
  const raw = event.body ?? '';
  return event.isBase64Encoded
    ? Buffer.from(raw, 'base64').toString('utf8')
    : raw;
}
