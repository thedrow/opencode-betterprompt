# Contract: `betterprompt.complete` RPC

The GUI and server parts share `src/rpc-def.ts`. The E2E tests observe these
methods as HTTP requests to `/api/rpc/betterprompt.complete/<method>`; they do
not stub them.

| Method | Input (essentials) | Output (essentials) | Used by |
| --- | --- | --- | --- |
| `complete` | `mode`, `text`, `count?`, `hint?`, `terse?`, `models?`, `model?`, `vale?`, `harper?` | `suggestions[]`, `model?`, `notice?` | All three completion modes, combine |
| `correct` | `text`, `lang?` | `text` | Autocorrect fallback to aspell |
| `hint` | `text`, `lang?` | `suggestions[]` | Instant dictionary hint in word mode |
| `cacheGet` | `prompt`, `settings`, `fuzzy?`, `ttl?` | `hit`, `prompt?`, `settings?`, `suggestions?`, `model?`, `notice?` | sqlite lookup from medium effort up |
| `cachePut` | `prompt`, `settings`, `suggestions[]`, `model?`, `notice?` | `stored` | Persisting a batch; seeding in E2E |
| `cacheClear` | - | `cleared` | Settings page and cache invalidation |
| `cacheStats` | - | `size` | Settings page cache row |
| `personalize` | `action`, `models?`, `feedbackPath?`, `count?`, `epochs?` | `cases?`, `before?`, `after?`, `diff?`, `applied?`, `reset?`, `notice?` | Settings personalization row |
| `ollama` | - | `available`, `models[]` | Settings download row |
| `pull` / `pullStatus` | `model` / - | `started`, `error?` / progress | Settings download row |

## Observable invariants

- A `complete` request's `count` equals the effort level's count, the
  confirmation override, or 1 for automatic requests.
- `cacheGet.settings` is the same serialized key both sides use; the E2E
  harness reads it from a real request instead of rebuilding it.
- `cacheGet` is only sent from medium effort upward.
- A `complete` request carries `terse`, the ordered `models` chain, and the
  Vale/Harper choices that were active.
- A combine request carries the marked suggestions joined by `\n---\n` as its
  `hint`, with `count: 1`.

## Error behavior

Errors cross the RPC boundary as rejected promises; the GUI turns them into the
panel error state or the backoff notice. The E2E tests never require a model
error: they assert the request shape, not a model's answer.
