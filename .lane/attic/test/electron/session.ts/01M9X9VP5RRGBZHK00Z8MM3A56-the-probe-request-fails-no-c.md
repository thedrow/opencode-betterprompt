---
id: 01M9X9VP5RRGBZHK00Z8MM3A56
anchor: async seedCache
created: 2026-12-15T16:51:34Z
norm: '1'
---

The probe request fails (no credentials) and the sticky panel keeps that failure on screen through the retype, so seedCache must wait for the probe to settle and close its panel; otherwise panel.waitFor is satisfied by the stale error panel and specs read it before the seeded batch arrives.
