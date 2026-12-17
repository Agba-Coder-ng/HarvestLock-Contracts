# Trustline prerequisites and the sponsored claim pattern (#458)

A farmer with a phone-provisioned wallet usually holds **no XLM**. A Soroban
claim needs three things a brand-new Stellar account does not have by default:

1. **Account reserves** — the base reserve for the account itself plus one
   reserve per trustline/subentry (0.5 XLM each on Stellar mainnet/testnet).
2. **A trustline** to the settlement asset (a Stellar Asset Contract's
   classic asset) so the wallet can hold and see its balance.
3. **A transaction fee** — paid in XLM by whoever submits the transaction.

This document describes how HarvestLock removes all three barriers for member
claims, and what the contract does and does not require.

## Contract side: claim requires only the member's auth

Every claim entry point (`claim_advance_1`, `claim_advance_2`,
`claim_all_open_tranches`) calls exactly one `require_auth()`:
the cooperative's. **It never requires the sponsor's, relayer's, or fee-bump
source's auth.** A relayer can pay fees and reserves for a claim without ever
being able to redirect the payout or hold a key on the member's behalf.

The regression test
`claim_advance_requires_only_the_claimants_auth_never_a_sponsor` in
`contracts/escrow/src/test.rs` enforces this under strict `mock_auths`:
- an auth entry from a sponsor-only address is rejected;
- the member's (cooperative's) own signature alone succeeds.

## Sponsor pattern

A sponsor is a relayer account (operated by the cooperative or HarvestLock's
backend) that funds the *transaction* envelope while the member signs the
*claim invocation*.

### 1. Sponsored reserves for the account and trustline

Before the first claim, the sponsor creates the member's trustline with
**sponsored reserves** (CAP-33). The member's account pays no XLM for it.

Using stellar-cli (testnet example; replace keys and asset):

```sh
# Create the member account, with the sponsor paying the reserve
stellar keys generate --global member-1 --network testnet --fund false
SPONSOR=$(stellar keys address sponsor)
MEMBER=$(stellar keys address member-1)

# Create the trustline on behalf of member-1, using member-1's signature
# for the asset and the sponsor as the reserve payer (sponsored reserves).
stellar tx new set-trustline \
  --source-account member-1 \
  --asset "USDC:<issuer>" \
  --sponsored-by "$SPONSOR" \
  --network testnet
```

Notes:
- The member still signs the trustline operation (their account owns the
  trustline); the sponsor only pays the reserve. Do **not** let the sponsor
  hold the member's key.
- If the trustline is created without sponsorship, the member account needs
  the base + trustline reserve in XLM before any claim can land.

### 2. Relayer fee-bumps the claim

The member signs the claim invocation in their wallet (Soroban auth entry).
Their wallet submits or hands an inner transaction XDR to the relayer.
`scripts/fee-bump-submit.mjs` wraps that inner transaction in a fee-bump
transaction paid by the sponsor and submits it:

```sh
FEE_BUMP_SECRET="$SPONSOR_SECRET" \
  node scripts/fee-bump-submit.mjs "$INNER_TX_XDR" \
  https://soroban-testnet.stellar.org
```

The inner transaction (and its member auth entry) is passed through
unchanged; the fee-bump source only pays the fee.

### 3. Abuse limits per member

Sponsorship is not free to the operator, so the off-chain sponsor service
must cap its exposure per member:

- **One claim per open tranche per commitment.** On-chain, a tranche can be
  claimed once (`AlreadyClaimed`); the sponsor service should deduplicate by
  `(contract_id, tranche)` before paying a fee.
- **Rate limit per member address**: e.g. at most N sponsored transactions
  per rolling 24h, and at most one in-flight fee-bump per member wallet.
- **Allow-list contract calls**: the sponsor only fee-bumps known claim
  methods (`claim_advance_1`, `claim_advance_2`,
  `claim_all_open_tranches`) on allow-listed contract IDs. It must refuse to
  wrap arbitrary invocations.
- **Fee cap per transaction**: reject inner transactions whose fee or
  resource footprint exceeds a fixed budget.
- **Reserve sponsorship cap**: only sponsor trustlines for the settlement
  asset, never arbitrary assets, and keep a per-member sponsored-reserve
  allowance.
- **Revocable sponsorship**: the sponsor can stop sponsoring future claims
  at any time without affecting the member's existing funds or claim rights.

These limits live in the relayer service (off-chain), not in the escrow
contract — the contract has no admin surface by design (PRD §4.5).

## Testnet transcript — claim from a zero-XLM account (acceptance criterion)

The acceptance criterion for #458 is a testnet transcript of a claim from an
account holding **zero XLM**. It requires testnet network access and a funded
sponsor key, so it was **not run in the development environment that produced
this PR**. To capture it:

```sh
# 1. Fresh member key, never funded (balance 0 XLM).
stellar keys generate --global member-zero --network testnet --fund false
stellar account balance --account "$(stellar keys address member-zero)" \
  --network testnet          # expect: account not found / 0 XLM

# 2. Sponsor creates the account + sponsored USDC trustline, then the
#    member signs the claim invocation (via a staging service or wallet).

# 3. Relayer fee-bumps and submits:
FEE_BUMP_SECRET="$SPONSOR_SECRET" node scripts/fee-bump-submit.mjs "$INNER_TX_XDR"

# 4. Record: inner tx hash, fee-bump tx hash, explorer links, member
#    balance before (0 XLM, 0 USDC) and after (0 XLM, claim amount USDC).
```

Paste the resulting hashes and stellar.expert links into the PR before
merging so the criterion is verifiably met.
