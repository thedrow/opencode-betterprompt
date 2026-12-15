---
id: 01M9X9VP3A243S9PXBRZVRBC8R
anchor: function measurePage
created: 2026-12-15T16:51:34Z
norm: '1'
sig: 3d57369659fb2568
body_hash: 2c6c892df0885e4d
raw_hash: a8b836c8349fbf79
lines: 4077-4089
---

Measured in the real app at 1280x763: chrome is 261px and the list padding/heading 42px, so 50vh (382px) left 77px = one row per page. PANEL_MIN_HEIGHT (min-height: min(440px, 80vh)) is what keeps a page of three; re-measure it if the header, composer row, utility row or bar change height.
