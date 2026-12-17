#!/usr/bin/env node
// Fee-bump submission helper for member claims (#458).
//
// A member (farmer) signs the claim transaction in their own wallet — the
// contract only ever checks that member's auth, never the sponsor's. This
// script wraps that already-signed inner transaction in a fee-bump
// transaction paid by a relayer/sponsor key and submits it, so the member
// needs no XLM for fees.
//
// Usage:
//   FEE_BUMP_SECRET=S... node scripts/fee-bump-submit.mjs <inner-tx-xdr> [rpc-url]
//
// Defaults to Stellar testnet Soroban RPC. The fee-bump source account must
// exist and hold XLM; it only pays the fee, it never signs the inner
// transaction's auth entries.
//
// Requires @stellar/stellar-sdk (v16+) in the caller's environment, e.g.:
//   npm install @stellar/stellar-sdk

import {
  FeeBumpTransactionBuilder,
  Keypair,
  Networks,
  SorobanRpc,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const [, , innerXdr, rpcUrlArg] = process.argv;
const sponsorSecret = process.env.FEE_BUMP_SECRET;
const rpcUrl = rpcUrlArg || "https://soroban-testnet.stellar.org";
const networkPassphrase = process.env.NETWORK_PASSPHRASE || Networks.TESTNET;

if (!innerXdr || !sponsorSecret) {
  console.error(
    "usage: FEE_BUMP_SECRET=S... node scripts/fee-bump-submit.mjs <inner-tx-xdr> [rpc-url]"
  );
  process.exit(2);
}

const sponsor = Keypair.fromSecret(sponsorSecret);
const rpc = new SorobanRpc.Server(rpcUrl);

// Rebuild only to read the inner transaction's fee; the inner transaction
// itself (including the member's signature and auth entries) is passed
// through untouched.
const inner = TransactionBuilder.fromXDR(innerXdr, networkPassphrase);
const baseFee = BigInt(inner.fee || "100");

const feeBump = new FeeBumpTransactionBuilder({
  feeSource: sponsor.publicKey(),
  baseFee: (baseFee * 2n).toString(),
  innerTransaction: inner,
})
  .setNetworkPassphrase(networkPassphrase)
  .build();

feeBump.sign(sponsor);

const response = await rpc.sendTransaction(feeBump);
console.log(
  JSON.stringify(
    {
      hash: response.hash,
      status: response.status,
      sponsor: sponsor.publicKey(),
      rpcUrl,
    },
    null,
    2
  )
);
