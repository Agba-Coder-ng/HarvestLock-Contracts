# Commitment schema history

Every field added to the on-chain `Commitment` struct (or any other stored
shape) bumps `SCHEMA_VERSION` in `contracts/escrow/src/lib.rs`. The contract
exposes the current value through `get_schema_version()` (no auth required,
read-only view). Old instances keep the schema they were deployed with; a new
instance is deployed per deal (see `docs/versioning.md`), so there is no
in-place migration.

| Version | Introduced | Change |
| --- | --- | --- |
| **v1** | Deployments 1–10 | Initial `Commitment` record: parties & token routing (`buyer`, `cooperative`, `warehouse_operator`, `token`), financial terms & schedules (`total_amount`, `advance1_bps`, `advance2_bps`, `claim_window_secs`, `remainder_window_secs`, `delivery_deadline`, `contracted_quantity`, `grade_price_bps`), state & lifecycle flags (`status`, `created_at`, the advance/remainder deadline-claim-expired-funded fields), attestation & settlement (`delivered_quantity`, `grade_index`, `settlement_bps`), oracle/FX state (`fx_resolved`, `fx_adjusted_total`, `fx_shortfall_amount`, `fx_shortfall_funded`, `fx_shortfall_deadline`), and dispute state (`dispute_pre_status`, `dispute_deadline`). |
| **v2** | #456 | Adds `meta: CommitmentMeta { crop: Symbol, region: Symbol, season: u32, agreement_hash: BytesN<32> }`, set once at `initialize`, immutable, returned by `get_metadata()` / `get_commitment()`, and published in the `CommitmentCreated` event. `initialize` gains a `meta` argument and a `price_index_config: Option<PriceIndexConfig>` argument; the price-index config itself is stored under `DataKey::PriceIndexConfig` and does not change the `Commitment` shape. |

## Related ABI changes in the same batch

- #455 adds `PriceIndexConfig`, `get_price_index_config()`,
  `get_price_index_base()`, and the optional `price_index_config` argument to
  `initialize`; `DataKey::PriceIndexConfig` and `DataKey::PriceIndexBase` are
  stored alongside `Commitment`.
- #457 adds `claim_all_open_tranches()`.
- #456 adds `get_metadata()` and `get_schema_version()`.
- `Error` gains `InvalidPriceIndexConfig = 39` (appended per the
  discriminant-stability rule; see `error_discriminants.snapshot`).

## Regenerating TypeScript bindings

`docs/ts-bindings-comparison.md` documents the binding workflow. After this
schema change the generated bindings must be regenerated from a fresh WASM:

```sh
stellar contract build
stellar contract bindings typescript \
  --wasm target/wasm32v1-none/release/harvestlock_escrow.wasm \
  --output-dir /tmp/escrow-bindings --overwrite
```

The regenerated package will show the new `initialize` arguments (`meta`,
`price_index_config`), the `Commitment.meta` field, `CommitmentMeta`,
`PriceIndexConfig`, `CommitmentCreated`, the new views (`get_metadata`,
`get_schema_version`, `get_price_index_config`, `get_price_index_base`), the
batch helper `claim_all_open_tranches`, and the 39th error variant. Regenerate
them in the app repo against the same WASM hash before deploying.
