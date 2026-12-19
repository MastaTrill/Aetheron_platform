# Base Sepolia Presale + Staking Rehearsal Evidence Packet

**Status:** TEMPLATE — fill after rehearsal  
**Network:** Base Sepolia (chain ID 84532)  
**Date executed:** YYYY-MM-DD  
**Operator:**  
**Reviewed commit SHA:**  
**Workflow run URL:**  
**Linked issues:** #206, #217, #219, Master Checklist  
**Plan:** `docs/BASE_SEPOLIA_REHEARSAL_PLAN_AND_EVIDENCE.md`

This template is not evidence. Leave `purchaseAuthorized` and `liquidityAuthorized` false. Do not paste secrets, private keys, mnemonics, or authenticated RPC URLs.

---

## 1. Deployment Summary

Record the four rehearsal contracts from `smart-contract/deployments/base-sepolia-presale-rehearsal.json`. The rehearsal token is disposable `MockAETH`, not canonical Base Mainnet AETH.

| Contract | Address | Tx Hash | Block | Runtime bytecode hash | ABI artifact | Verified |
|----------|---------|---------|-------|-----------------------|--------------|----------|
| MockAETH | `0x...` | `0x...` | | `0x...` | `smart-contract/artifacts/contracts/MockAETH.sol/MockAETH.json` | [ ] |
| SuccessPresale (`AetheronPresaleV2`) | `0x...` | `0x...` | | `0x...` | `smart-contract/artifacts/contracts/AetheronPresale.sol/AetheronPresaleV2.json` | [ ] |
| RefundPresale (`AetheronPresaleV2`) | `0x...` | `0x...` | | `0x...` | `smart-contract/artifacts/contracts/AetheronPresale.sol/AetheronPresaleV2.json` | [ ] |
| AetheronStaking | `0x...` | `0x...` | | `0x...` | `smart-contract/artifacts/contracts/AetheronStaking.sol/AetheronStaking.json` | [ ] |
| Treasury | `0x...` | n/a | | n/a | n/a | n/a |
| Multisig (if any) | not in current rehearsal script unless separately deployed | | | | | |
| Timelock (if any) | not in current rehearsal script unless separately deployed | | | | | |

## 2. Path Coverage Checklist

- [ ] Presale success path
- [ ] Presale cancellation path
- [ ] Refund path
- [ ] Claim path
- [ ] Treasury withdrawal path
- [ ] Staking deposit
- [ ] Locked unstake rejection
- [ ] Staking emergency exit
- [ ] Owner / role checks

## 3. Evidence Artifacts (attach or link)

- [ ] Reviewed commit SHA
- [ ] Workflow run URL for **Base Sepolia Presale Rehearsal**
- [ ] Readiness artifact `base-sepolia-presale-readiness-<run-id>`
- [ ] Rehearsal artifact `base-sepolia-presale-rehearsal-<run-id>`
- [ ] Full transaction list from the manifest (`hash`, `blockNumber`, `status`, `gasUsed`)
- [ ] Explorer links: `https://sepolia.basescan.org/tx/<hash>` and `https://sepolia.basescan.org/address/<address>#code`
- [ ] Bytecode hashes for every deployed contract
- [ ] ABI artifact paths listed above
- [ ] BaseScan verification URLs
- [ ] Manifest path `smart-contract/deployments/base-sepolia-presale-rehearsal.json` and SHA-256 digest
- [ ] CI links: Contract Security Validation, and Presale Security Gate / Presale PR Gate / Presale Operations Preflight when those runs exist
- [ ] Forge `forge build` result and Slither `slither-report` artifact for the same commit
- [ ] Redacted readiness, deployment, and source-verification logs
- [ ] Owner / treasury / multisig / timelock separation notes
- [ ] Screenshots or RPC state dumps (optional; must be redacted)
- [ ] Confirmation that no secrets, keys, or authenticated RPC URLs are included

## 4. Separation Review

| Role | Address | Notes |
|------|---------|-------|
| Owner | | |
| Treasury | | |
| Multisig | | |
| Timelock | | |

## 5. Sign-off

- Rehearsal complete: [ ]
- Evidence packet complete: [ ]
- Ready to request #219 authorization: [ ]

**Operator signature / date:**
