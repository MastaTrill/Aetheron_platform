# Base Sepolia Operator Runbook — AETH Presale + Staking Rehearsal

**Purpose:** Operator companion for the protected Base Sepolia rehearsal.  
**Plan and evidence contract:** `docs/BASE_SEPOLIA_REHEARSAL_PLAN_AND_EVIDENCE.md`  
**Canonical workflow runbook:** `docs/BASE_SEPOLIA_REHEARSAL_RUNBOOK.md`

**Network:** Base Sepolia (chain ID `84532`)  
**Do not** use mainnet keys, mainnet RPC, or production deploy scripts for this runbook.  
**Do not** set `purchaseAuthorized` or `liquidityAuthorized` to `true`.

This file previously listed generic Hardhat/Foundry examples. Use only the scripts and workflow below.

---

## 0. Preconditions

- [ ] Reviewed commit SHA recorded
- [ ] Funded Base Sepolia wallet (test ETH only; script minimum `0.01` ETH)
- [ ] Private key available **locally only** (never commit)
- [ ] `BASE_SEPOLIA_RPC_URL` set (public or private RPC; never commit authenticated URLs)
- [ ] `smart-contract/.env` created from `smart-contract/.env.example` on a trusted machine
- [ ] Evidence templates ready:
  - `docs/evidence/BASE_SEPOLIA_REHEARSAL_TEMPLATE.md`
  - `docs/evidence/base-sepolia-rehearsal.template.json`

```bash
cd smart-contract
npm ci
npm run compile
npm test
```

Dry-run readiness (no chain writes):

```bash
DRY_RUN=true npm run rehearsal:base-sepolia:presale
```

Preferred protected path: GitHub Actions workflow **Base Sepolia Presale Rehearsal** (`.github/workflows/base-sepolia-presale-rehearsal.yml`) with `broadcast: false` first.

---

## 1. Deploy stack on Base Sepolia

Live writes require the confirmation string `DEPLOY_BASE_SEPOLIA_REHEARSAL`. Do not run this from an untrusted session.

Workflow: dispatch **Base Sepolia Presale Rehearsal** with `broadcast: true` and confirmation `DEPLOY_BASE_SEPOLIA_REHEARSAL`.

Local equivalent, from `smart-contract/`:

```bash
CONFIRM_BASE_SEPOLIA_REHEARSAL=DEPLOY_BASE_SEPOLIA_REHEARSAL \
  npm run rehearsal:base-sepolia:presale
```

That command runs `smart-contract/scripts/deploy-base-sepolia-presale-rehearsal.mjs` and writes:

`smart-contract/deployments/base-sepolia-presale-rehearsal.json`

Record for **every** rehearsal contract (`MockAETH`, `SuccessPresale`, `RefundPresale`, `AetheronStaking`):

- address
- deploy tx hash
- block number
- runtime bytecode hash
- ABI artifact path
- BaseScan Sepolia verification URL

---

## 2. Exercise required paths

The deploy script exercises these paths automatically. Capture the manifest transaction hashes:

1. Presale **success** path (`buyTokens` → `finalize` → `claimTokens` → `withdrawFunds`)
2. Presale **cancel** path
3. **Refund** path (`claimRefund`)
4. **Claim** path
5. **Treasury withdrawal** path
6. Staking **deposit** (`depositRewards`) and **stake**
7. Locked **unstake** rejection, then **emergencyUnstake**
8. Non-owner `cancel` and `updatePoolStatus` rejection

Then verify sources:

```bash
npm run verify:base-sepolia:rehearsal
```

---

## 3. Separation review

Document:

| Role | Address | Controlled by |
|------|---------|---------------|
| Owner / deployer | | |
| Treasury | | |
| Multisig | not deployed by the current rehearsal script | |
| Timelock | not deployed by the current rehearsal script | |

Confirm no single EOA inappropriately holds all critical roles if a later production design requires separation. Rehearsal treasury may equal the deployer; that does not approve production ownership.

---

## 4. Package evidence

1. Fill `BASE_SEPOLIA_REHEARSAL_TEMPLATE.md`
2. Fill `base-sepolia-rehearsal.template.json`
3. Compute manifest digest (SHA-256 of the final JSON)
4. Commit evidence under `docs/evidence/` or retain the workflow artifact — never keys
5. Keep `docs/LAUNCH_HARDENING_CHECKLIST.md` unchecked until a reviewer accepts the packet
6. Comment on issue **#206** with the workflow URL, manifest digest, and explorer links

---

## 5. Hard rules

- Sepolia success does **not** authorize mainnet trading, purchases, or presale launch.
- Do not copy Sepolia addresses into production frontend config.
- Keep `purchaseAuthorized: false` and `liquidityAuthorized: false`.
- Do not enable trading until `docs/TRADING_AND_LIQUIDITY_PLAN.md` preconditions are met.

---

## Related

- Issue #206 (plan and evidence requirements)
- `docs/BASE_SEPOLIA_REHEARSAL_PLAN_AND_EVIDENCE.md`
- `docs/BASE_SEPOLIA_REHEARSAL_RUNBOOK.md`
- `docs/runbooks/BASE_SEPOLIA_PLATFORM_REHEARSAL.md`
- `docs/TRADING_AND_LIQUIDITY_PLAN.md`
- `PROJECT_STATUS.md`
