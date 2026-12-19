# Base Sepolia Rehearsal Plan and Evidence Requirements

**Issue:** [#206](https://github.com/MastaTrill/Aetheron_platform/issues/206)  
**Status:** Plan documented. Rehearsal **not executed**.  
**Network:** Base Sepolia only (`chainId` `84532`)  
**Does not authorize** Base Mainnet transactions, public purchases, trading changes, or liquidity.

This document is the #206 plan and evidence contract. Execution details live in the existing runbooks. Do not treat this file as proof that a rehearsal ran.

Related records already in the repository:

- Operator workflow runbook: `docs/BASE_SEPOLIA_REHEARSAL_RUNBOOK.md`
- Local operator sequence: `docs/runbooks/BASE_SEPOLIA_PLATFORM_REHEARSAL.md`
- Evidence templates: `docs/evidence/BASE_SEPOLIA_REHEARSAL_TEMPLATE.md`, `docs/evidence/base-sepolia-rehearsal.template.json`
- Launch checklist (items stay unchecked until evidence exists): `docs/LAUNCH_HARDENING_CHECKLIST.md`
- Historical non-execution note: `docs/evidence/REHEARSAL_NOT_EXECUTED_2026-09-04.md`

As of this writing, `smart-contract/deployments/base-sepolia-presale-rehearsal.json` is absent and the **Base Sepolia Presale Rehearsal** workflow has no recorded runs. Issue #206 stays open until a reviewed artifact reaches manifest status `verified-rehearsal`.

## 1. Scope and fail-closed boundaries

The rehearsal deploys **fresh, disposable Base Sepolia contracts** from a reviewed commit. It exercises the current source implementations of the production presale and staking contracts. It does not reuse, mutate, or replace live Base Mainnet deployments.

| Boundary | Required state |
|----------|----------------|
| Network | Base Sepolia `84532` only. The deploy script asserts this chain ID. |
| Production AETH V1 | `0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e` on Base Mainnet `8453`. Never used as a rehearsal token. |
| Production presale | `0xe0A3B6368312dFd3E7E76202e673f895f8235A3d`. Closed; do not reuse. |
| AETH V2 | `prepared_not_deployed` in `smart-contract/deployments/aeth-v2-migration.json`. Out of this rehearsal. |
| Frontend purchase gate | `purchaseAuthorized: false` in `presale-config.js` |
| Liquidity gate | `liquidityAuthorized: false` in `presale-config.js` and `smart-contract/deployments/aeth-base.json` |
| Mainnet / production | Zero Base Mainnet writes, zero production deploys, zero wallet or key handling in this documentation task |
| Checklist | Do **not** check Base Sepolia items in `docs/LAUNCH_HARDENING_CHECKLIST.md` until reviewed evidence exists |

A successful rehearsal is necessary evidence for later review. It is not a launch authorization, not a #219 substitute, and not permission to set `purchaseAuthorized` or `liquidityAuthorized` to `true`.

Never copy a Base Sepolia address into production frontend configuration.

## 2. Current production contract set versus rehearsal set

Issue #206 asks for the Base Sepolia sequence for the **current production contract set**. In this repository that means the live Base implementations that the rehearsal script actually compiles and deploys, plus a disposable test token.

### Production records (read-only context; not rehearsal targets)

| Role | Source | Address / status |
|------|--------|------------------|
| Canonical AETH V1 | `smart-contract/deployments/aeth-base.json` | `0xecf7E17faE148C01E1b5008A31Dfd2d1B6608E4e` |
| Corrected presale (`AetheronPresaleV2`) | `smart-contract/deployments/presale-base.json` | `0xe0A3B6368312dFd3E7E76202e673f895f8235A3d` (closed) |
| Recorded owner / treasury | same deployment records and `presale-config.js` | `0x15b9F8ecedafD69Eb1dD93E51fE522690Bf6B7C2` |
| Canonical staking contract | none recorded under `smart-contract/deployments/` | Public Base staking is not launched |

### Rehearsal deployments (created only if an operator later runs the protected workflow)

The script `smart-contract/scripts/deploy-base-sepolia-presale-rehearsal.mjs` deploys:

| Manifest label | Source | Contract |
|----------------|--------|----------|
| `MockAETH` | `smart-contract/contracts/MockAETH.sol` | Disposable `MockAETH` (`mAETH`) |
| `SuccessPresale` | `smart-contract/contracts/AetheronPresale.sol` | `AetheronPresaleV2` success-path instance |
| `RefundPresale` | `smart-contract/contracts/AetheronPresale.sol` | `AetheronPresaleV2` refund-path instance |
| `AetheronStaking` | `smart-contract/contracts/AetheronStaking.sol` | `AetheronStaking` bound to the fresh mock token |

`MockAETH` stands in for AETH so the rehearsal never touches the canonical Base Mainnet token. Production bytecode identity is reviewed separately from rehearsal addresses.

Out of scope for this rehearsal: AETH V2, `AetheronMultiSigTreasury`, NFT, vendor, subscription, Sentinel, Polygon, and any Base Mainnet deploy script (`deploy:base`, `deploy:aeth-v2:base`, `deploy:presale`, and similar).

## 3. Required configuration, roles, and verification inputs

### Protected GitHub environment

Workflow: `.github/workflows/base-sepolia-presale-rehearsal.yml`  
Environment name: `base-sepolia-presale`

Required before a live run:

- at least one required deployment reviewer
- deployment branch restrictions allowing only the reviewed release branch or `main`
- secret `BASE_SEPOLIA_RPC_URL`
- secret `BASE_SEPOLIA_DEPLOYER_PRIVATE_KEY` (mapped to `PRIVATE_KEY` inside the workflow)
- secret `BASESCAN_API_KEY` or `ETHERSCAN_API_KEY`
- optional environment variable `REHEARSAL_TREASURY_ADDRESS`

Local operator values, if used instead of the workflow, come from `smart-contract/.env.example` and must stay off git:

- `PRIVATE_KEY`
- `BASE_SEPOLIA_RPC_URL`
- `BASESCAN_API_KEY` or `ETHERSCAN_API_KEY`

### Script defaults (override only with recorded values)

From `smart-contract/scripts/deploy-base-sepolia-presale-rehearsal.mjs`:

| Variable | Default | Constraint |
|----------|---------|------------|
| `MIN_REHEARSAL_BALANCE_ETH` | `0.01` | Deployer must hold at least this much Base Sepolia ETH |
| `REHEARSAL_PURCHASE_ETH` | `0.0001` | Must be positive |
| `REHEARSAL_RATE` | `1000000` | Must be positive |
| `REHEARSAL_START_DELAY_SECONDS` | `20` | 5–300 |
| `REHEARSAL_DURATION_SECONDS` | `3600` | At least 300 |
| `REHEARSAL_TREASURY_ADDRESS` | deployer address | Valid nonzero address |
| `CONFIRM_BASE_SEPOLIA_REHEARSAL` | unset | Must equal `DEPLOY_BASE_SEPOLIA_REHEARSAL` for a live write |
| `DRY_RUN` | unset | `true` performs readiness only |
| `ALLOW_REHEARSAL_OVERWRITE` | unset | Workflow sets `true` on the broadcast job |

Hardhat network `baseSepolia` in `smart-contract/hardhat.config.js` uses chain ID `84532` and `BASE_SEPOLIA_RPC_URL` (default `https://sepolia.base.org`). The rehearsal scripts talk to RPC directly; they still require the same chain ID.

### Ownership and treasury roles to record

| Role | Rehearsal expectation | Production note |
|------|----------------------|-----------------|
| Deployer / owner | Address derived from the rehearsal key; recorded as `manifest.deployer` | Production owner remains the recorded Base EOA until a separate ownership review |
| Treasury | `manifest.treasury`; may equal the deployer for a disposable testnet run | Production owner and treasury currently share `0x15b9F8ecedafD69Eb1dD93E51fE522690Bf6B7C2`; separation remains a mainnet gate |
| Multisig | Not deployed by the rehearsal script | Record “not in rehearsal scope” unless a later reviewed plan adds it |
| Timelock | Not deployed by the rehearsal script | Record “not in rehearsal scope” unless a later reviewed plan adds it |

`AetheronPresaleV2` stores `treasury` as an immutable constructor argument. `AetheronStaking` uses `Ownable` with the deployer as owner. The live script asserts that a random non-owner cannot `cancel` the success presale or `updatePoolStatus` on staking.

## 4. Preconditions and dry-run checklist

Complete every item before any broadcast. Stop if any item fails.

- [ ] Reviewed commit SHA recorded (`git rev-parse HEAD`)
- [ ] Working tree does not contain `.env`, private keys, mnemonics, or authenticated RPC URLs
- [ ] `purchaseAuthorized` is still `false` in `presale-config.js`
- [ ] `liquidityAuthorized` is still `false` in `presale-config.js` and `smart-contract/deployments/aeth-base.json`
- [ ] No Base Mainnet RPC, mainnet key, or production deploy workflow is in use
- [ ] `cd smart-contract && npm ci && npm run compile && npm test` passes on the reviewed commit
- [ ] Contract Security Validation evidence for that commit is identified (Hardhat tests, Slither, Forge build) when those workflow runs exist
- [ ] Protected environment `base-sepolia-presale` has a reviewer and branch restrictions
- [ ] Deployer holds at least `0.01` Base Sepolia ETH
- [ ] RPC reports chain ID `84532`
- [ ] Readiness path completed with **no chain writes**:
  - workflow: **Base Sepolia Presale Rehearsal** with `broadcast: false` and blank `confirmation`
  - or local: `DRY_RUN=true npm run rehearsal:base-sepolia:presale`
- [ ] Readiness output contains `BASE SEPOLIA PRESALE REHEARSAL READINESS: PASS`
- [ ] Workflow readiness artifact name recorded: `base-sepolia-presale-readiness-<run-id>`

The deploy script fails closed without `BASE_SEPOLIA_RPC_URL` and `PRIVATE_KEY`. That failure is expected in an unconfigured environment and is not rehearsal evidence.

## 5. Step-by-step rehearsal verification sequence

Use only these repository entry points. Do not substitute archived Hardhat/Foundry examples.

### 5.1 Offline compile and tests

```bash
cd smart-contract
npm ci
npm run compile
npm test
```

`npm test` compiles, then runs `node --test --test-concurrency=1 test/*.test.js`. There is no separate staking unit-test file under `smart-contract/test/`; staking path coverage for this gate is the live rehearsal assertions plus source review of `AetheronStaking.sol`.

Optional related CI for the same commit, when present:

- **Contract Security Validation** (`.github/workflows/contract-security-validation.yml`): Hardhat tests, Slither via Foundry (`--fail-high`), `forge build`
- **Presale Security Gate** (`.github/workflows/presale-security-ci.yml`)
- **Presale PR Gate** (`.github/workflows/presale-pr-gate.yml`)
- **Presale Operations Preflight** (`.github/workflows/presale-ops-preflight.yml`)

### 5.2 Readiness (no writes)

Preferred path: GitHub Actions workflow **Base Sepolia Presale Rehearsal**.

1. Dispatch with `broadcast: false` and `confirmation` blank.
2. Confirm the readiness job:
   - validates environment reviewer and branch policy
   - `npm ci`, `npm run compile`, `npm test`
   - runs `DRY_RUN=true npm run rehearsal:base-sepolia:presale`
   - uploads `base-sepolia-presale-readiness-<run-id>`

Local equivalent, from `smart-contract/`:

```bash
DRY_RUN=true npm run rehearsal:base-sepolia:presale
```

### 5.3 Guarded Base Sepolia broadcast

Only after readiness is green. This step writes to Base Sepolia. It is **not** part of documenting #206 and must not be run from an untrusted agent session.

Workflow inputs:

- `broadcast`: `true`
- `confirmation`: `DEPLOY_BASE_SEPOLIA_REHEARSAL`

Local equivalent, from `smart-contract/`:

```bash
CONFIRM_BASE_SEPOLIA_REHEARSAL=DEPLOY_BASE_SEPOLIA_REHEARSAL \
  npm run rehearsal:base-sepolia:presale
```

The script then:

1. Deploys `MockAETH`, `SuccessPresale`, `RefundPresale`, and `AetheronStaking`
2. Funds both presales with mock tokens
3. Approves staking and calls `depositRewards`
4. Waits until the sale start timestamp
5. Asserts non-owner `cancel` and `updatePoolStatus` revert
6. Success path: `buyTokens` → `finalize` → `claimTokens` → `withdrawFunds`
7. Refund path: `buyTokens` → `cancel` → `claimRefund`
8. Staking path: `stake(0, …)` → early `unstake` rejected → `emergencyUnstake`
9. Writes `smart-contract/deployments/base-sepolia-presale-rehearsal.json`
10. Prints `manifestSha256`

Constructor funding used by the script:

- Success presale: `softCap = hardCap = purchaseWei`, `min = max = purchaseWei`
- Refund presale: `hardCap = purchaseWei * 2`, buy amount `purchaseWei` (below hard cap)
- Staking: pool `0` is the constructor 30-day pool; `MIN_STAKING_PERIOD` is 1 hour

A normal unlocked `unstake` is not executed on the public rehearsal because pool `0` remains locked. The live proof is the early-unstake rejection plus `emergencyUnstake`. Time-lock success remains a source/offline review item, not a reason to weaken `MIN_STAKING_PERIOD` or pool lock duration.

`AetheronPresaleV2` and `AetheronStaking` have no pause entry point. Do not invent a pause transaction for this contract set.

### 5.4 Source verification

```bash
cd smart-contract
npm run verify:base-sepolia:rehearsal
```

Implemented by `smart-contract/scripts/verify-base-sepolia-rehearsal.mjs`. It requires the rehearsal manifest, Hardhat build-info, and `ETHERSCAN_API_KEY` or `BASESCAN_API_KEY`. On success, each of the four contracts receives `verification.url` on `https://sepolia.basescan.org/address/<address>#code`, and manifest `status` becomes `verified-rehearsal`.

The workflow then writes `base-sepolia-presale-manifest.sha256` and uploads artifact `base-sepolia-presale-rehearsal-<run-id>`.

## 6. Functional test matrix

| Path | Contract call | Expected result | Evidence field |
|------|---------------|-----------------|----------------|
| Buy (success) | `SuccessPresale.buyTokens` | Hard cap reached | `transactions.successBuy` |
| Finalize | `SuccessPresale.finalize` | `finalized == true` | `transactions.successFinalize`, `assertions.successFinalized` |
| Claim | `SuccessPresale.claimTokens` | Buyer token balance increases by funded amount; `tokensOwed` cleared | `transactions.successClaim`, `assertions.successTokensClaimed` |
| Treasury withdrawal | `SuccessPresale.withdrawFunds` | Presale ETH balance `0` | `transactions.successWithdraw` |
| Buy (refund) | `RefundPresale.buyTokens` | Contribution recorded below hard cap | `transactions.refundBuy` |
| Cancel | `RefundPresale.cancel` | `cancelled == true`, `refundsAvailable == true` | `transactions.refundCancel`, `assertions.refundCancelled` |
| Refund | `RefundPresale.claimRefund` | Contribution cleared; contract ETH `0` | `transactions.refundClaim`, `assertions.refundContributionCleared` |
| Stake | `AetheronStaking.stake(0, …)` | Stake count `1` | `transactions.stake` |
| Unstake (locked) | `AetheronStaking.unstake` | Reverts while locked / before minimum period | `assertions.earlyUnstakeRejected` |
| Emergency control | `AetheronStaking.emergencyUnstake` | Stake count `0`, `totalStaked == 0` | `transactions.emergencyUnstake`, `assertions.stakingEmergencyExitCleared` |
| Privileged presale | non-owner `cancel` | Reverts | `assertions.nonOwnerCancelRejected` |
| Privileged staking | non-owner `updatePoolStatus` | Reverts | `assertions.nonOwnerPoolUpdateRejected` |

Rejected contribution outside min/max limits is covered by the offline Hardhat suite (`smart-contract/test/AetheronPresaleGuards.test.js` and related presale tests), not by the live rehearsal script. Record the reviewed commit’s `npm test` / CI result for that coverage.

## 7. Required read-only evidence artifacts

Collect evidence only after a real run. Empty templates are not evidence.

### 7.1 Identity

| Artifact | Format |
|----------|--------|
| Reviewed commit | Full 40-character SHA |
| Workflow | Name `Base Sepolia Presale Rehearsal`, run ID, and URL `https://github.com/MastaTrill/Aetheron_platform/actions/runs/<run-id>` |
| Readiness artifact | `base-sepolia-presale-readiness-<run-id>` |
| Rehearsal artifact | `base-sepolia-presale-rehearsal-<run-id>` |
| Manifest | `smart-contract/deployments/base-sepolia-presale-rehearsal.json` with `status: verified-rehearsal` |
| Manifest digest | SHA-256 hex of the final manifest file; workflow file `base-sepolia-presale-manifest.sha256` |

### 7.2 Per-contract records

For `MockAETH`, `SuccessPresale`, `RefundPresale`, and `AetheronStaking`:

- address
- deployment tx hash, block number, status, gas used (`contracts.<label>.deployment`)
- runtime bytecode hash (`contracts.<label>.runtimeCodeHash`, keccak256 of runtime code)
- constructor arguments
- ABI reference: Hardhat artifact path after `npm run compile`
  - `smart-contract/artifacts/contracts/MockAETH.sol/MockAETH.json`
  - `smart-contract/artifacts/contracts/AetheronPresale.sol/AetheronPresaleV2.json`
  - `smart-contract/artifacts/contracts/AetheronStaking.sol/AetheronStaking.json`
- BaseScan Sepolia URL `https://sepolia.basescan.org/address/<address>` and source URL `...#code`
- transaction URL `https://sepolia.basescan.org/tx/<hash>`

Do not commit `smart-contract/artifacts/`; record the artifact path and, if needed, a hash of the ABI JSON from the reviewed compile.

### 7.3 Transaction and log capture

Each transaction record in the manifest uses:

```json
{
  "hash": "0x…",
  "blockNumber": 0,
  "status": 1,
  "gasUsed": "…"
}
```

Required transaction keys after a complete script run:

- deployments for the four contracts
- `fundSuccessPresale`, `fundRefundPresale`
- `approveStaking`, `depositStakingRewards`
- `successBuy`, `successFinalize`, `successClaim`, `successWithdraw`
- `refundBuy`, `refundCancel`, `refundClaim`
- `stake`, `emergencyUnstake`

Logs to retain (redacted):

- `base-sepolia-presale-readiness.log`
- `base-sepolia-presale-deployment.log`
- `base-sepolia-presale-source-verification.log`

Optional screenshots: explorer pages showing verified source and successful receipts. Screenshots must not include wallet seed phrases, private keys, or authenticated RPC URLs.

### 7.4 CI, Forge, and Slither

For the same reviewed commit, archive:

- CI run URLs for **Contract Security Validation**, and for **Presale Security Gate** / **Presale PR Gate** / **Presale Operations Preflight** when those workflows ran
- `npm test` result from the readiness job
- Forge: `forge build` result from the Contract Security Validation `forge-build` job
- Slither: `smart-contract/slither-report.json` artifact `slither-report` from the `slither` job (`--fail-high`)

A green CI run is supporting evidence. It does not replace the `verified-rehearsal` manifest.

### 7.5 Packet files

Fill, do not leave as templates:

- `docs/evidence/BASE_SEPOLIA_REHEARSAL_TEMPLATE.md`
- `docs/evidence/base-sepolia-rehearsal.template.json`

Store completed copies under `docs/evidence/` with a date suffix, or attach them to the reviewed workflow artifact. Commit only public addresses, hashes, URLs, and digests.

## 8. Redaction rules

Evidence packets, logs, screenshots, and issue comments must omit:

- private keys, mnemonics, seed phrases, keystore JSON
- `BASE_SEPOLIA_DEPLOYER_PRIVATE_KEY`, `PRIVATE_KEY`, API keys, GitHub tokens
- authenticated or credentialed RPC URLs
- `.env` files
- unredacted workflow secret dumps

Allowed public values: chain ID, contract addresses, transaction hashes, block numbers, bytecode hashes, constructor arguments, explorer URLs, commit SHAs, workflow run URLs, artifact names, and SHA-256 digests.

`scripts/scan-tracked-secrets.mjs` is the repository secret scan. A documentation or evidence commit must pass that scan.

## 9. Acceptance

Issue #206 documentation is complete when this plan and the evidence format exist in `docs/`.

Issue #206 **execution** acceptance remains:

1. Protected workflow artifact reviewed
2. Manifest status `verified-rehearsal`
3. Explorer links, bytecode hashes, ABI references, CI / Forge / Slither links, and redacted logs retained
4. `docs/LAUNCH_HARDENING_CHECKLIST.md` Base Sepolia items updated **only** from that evidence

Until those execution items exist, keep every Base Sepolia checklist box unchecked.

## 10. Explicit non-claims

- This plan does not execute a rehearsal.
- This plan does not authorize Base Mainnet deploys, purchases, `enableTrading()`, or liquidity.
- `purchaseAuthorized` remains `false`.
- `liquidityAuthorized` remains `false`.
- Closing or updating #217 by path-evidence substitution does not complete #206.
- Physical device QA, HOLD issues, and production deploys are outside this document.
