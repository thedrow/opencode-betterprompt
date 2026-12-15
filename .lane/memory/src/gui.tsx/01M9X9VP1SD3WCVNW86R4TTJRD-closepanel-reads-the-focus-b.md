---
id: 01M9X9VP1SD3WCVNW86R4TTJRD
anchor: function closePanel
created: 2026-12-15T16:51:34Z
norm: '1'
sig: fe3de572360c0e00
body_hash: cabe6ff1371130d1
raw_hash: 81f424a60121087c
lines: 2754-2787
---

closePanel reads the focus before the panel unmounts and gives it back to the composer. The panel().open effect runs after the textarea is gone, so it cannot do this: focus fell to <body>, where no completion chord is served.
