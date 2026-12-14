---
id: 01M9SH2TW4ASDYMVPDJ60Q2QXG
anchor: cacheGet
created: 2026-12-14T05:40:51Z
norm: '1'
---

The RPC output schema rejects explicit undefined: returning model/notice unconditionally made cacheGet fail with rpc.invalid_output for any entry without a notice. Spread only defined fields. Covered by test/opencode.test.ts.
