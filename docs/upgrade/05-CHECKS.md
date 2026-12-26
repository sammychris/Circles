# Upgrade verification • merge 635dafe

The source tested is the merge of ae8cdc8 and b6c556c on upgrade. The subsequent handoff edits are confined to docs/upgrade. No live service was deployed or migrated.

| Check | Outcome |
|---|---|
| Ancestry | All 23 incoming commits included. No merge conflicts. |
| Dependencies | npm ci --ignore-scripts --prefer-offline --no-fund --no-audit restored 973 packages from the existing lock. npm reported a nested React DOM peer warning and deprecation notices. No dependency manifests edited. |
| Jest | npm test -- --runInBand --silent passed 320 tests across all 32 suites in 66.284 seconds on the full rerun. First run had one five-second timeout in teamNotes.test.tsx with subsequent teardown diagnostics. No timeout override, assertion changes or skipped tests on rerun. Monitor on cold CI. |
| Database | node scripts/test-db.js passed 189 checks in disposable in-memory Postgres. These include migration and access checks. No production connection. |
| TypeScript | No-emit check passed with the installed compiler in a Node worker with 24 MB stack after installation completed. A preliminary attempt during dependency extraction lacked React Native declarations. |
| Design packet | Verified all 50 indexed PNGs, original HTML script syntax and unchanged prototype and screenshot files versus the design commit. |
| Lint | Unavailable. The checkout has no configured ESLint binary. Do not install or change project tooling implicitly. |

Still separate from local checks are real-phone audio, cross-device push alerts, actual network interruptions, professional verification, live moderation, and any production migration or release. See 00-MERGED-BASELINE.md and 04-ACCEPTANCE.md.
