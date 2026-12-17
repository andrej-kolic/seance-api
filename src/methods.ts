/**
 * The JSON-RPC methods the proxy forwards, all that Séance's `/wallet` and
 * `/nfts` pages call on mainnet. A method missing here gets a "Method not found" reply
 * instead of reaching the RPC provider, so a new call in Séance must be added
 * here first; Séance's tests use a mock RPC and won't catch a missing one.
 */
export const ALLOWED_METHODS = [
  // Balances, holdings and history (Séance's @repo/core wallet api.ts).
  'getBalance',
  'getSignaturesForAddress',
  'getTokenAccountsByOwner',
  // One row of the recent-transactions list: its direction, counterparty,
  // amount and token, read from the jsonParsed transaction.
  'getTransaction',
  // Checks before a send: fee, recipient and rent.
  'getFeeForMessage',
  'getAccountInfo',
  'getMinimumBalanceForRentExemption',
  // A send through @solana/kit-plugin-rpc: blockhash, compute-unit estimate,
  // the send itself, then its confirmation (statuses and block height).
  'getLatestBlockhash',
  'simulateTransaction',
  'sendTransaction',
  'getSignatureStatuses',
  'getEpochInfo',
  // The `/nfts` page's list of an account's NFTs. A DAS method, which not
  // every provider serves: Helius does, PublicNode answers "Method not found".
  'getAssetsByOwner',
] as const;

export type AllowedMethod = (typeof ALLOWED_METHODS)[number];

const allowed: ReadonlySet<string> = new Set(ALLOWED_METHODS);

/** Whether the proxy forwards `method`, e.g. `getBalance` → true. */
export function isAllowedMethod(method: string): method is AllowedMethod {
  return allowed.has(method);
}
