---
id: 01M9SH2TW9NSKSP2E4NNJE4KWX
anchor: function truncateText
created: 2026-12-14T05:40:51Z
norm: '1'
sig: 6c4edf5a35ad4476
body_hash: af87438e9fd5bd0e
raw_hash: c419b967adf5459b
lines: 72-78
---

The 12k prompt cap must not split a surrogate pair: slice(0, 12000) can leave a lone high surrogate on unicode text. truncateText drops the half pair instead.
