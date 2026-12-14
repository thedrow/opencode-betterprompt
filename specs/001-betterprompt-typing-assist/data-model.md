# Data Model: BetterPrompt typing assist

These are the runtime entities the specifications talk about; the E2E tests
observe them through the DOM and the RPC traffic, never by importing internals.

## PanelState

| Field | Type | Notes |
| --- | --- | --- |
| open | boolean | Panel visible |
| mode | `word` \| `paragraph` \| `prompt` | Completion mode |
| auto | boolean | Opened by typing rather than a hotkey |
| loading | boolean | Request running |
| error | string? | Failed request message |
| suggestions | string[] | Current batch |
| index | number | Active suggestion |
| selected | number[] | Marked indices, in mark order |
| base | string | Composer text the batch was requested for |
| model | {providerID, modelID, variant?}? | Answering model |
| startedAt / eta / duration | number? | Timing display |
| cached | boolean | Served from a cache |
| confirm / confirmPaid / confirmCount | boolean / boolean / number? | Prompt confirmation |

## EffortLevel

| Field | Type | Notes |
| --- | --- | --- |
| name | string | `low`, `medium`, `high` by default |
| model | string? | `quick`, `smart`, `composer` or `provider/model` |
| variant | string? | Model variant |
| count | number? | Suggestions for this level (1..6) |
| paid | boolean | Try external models before local ones |

## SessionEffort

| Field | Type | Notes |
| --- | --- | --- |
| key | string | Routed session key |
| index | number | Active level |
| touched | boolean | The user changed it |

## CacheEntry

| Field | Type | Notes |
| --- | --- | --- |
| prompt | string | Normalized prompt |
| settings | string | Serialized generation settings |
| suggestions | string[] | Batch |
| model | CacheModel? | Answering model |
| notice | string? | User-facing message |
| at | number? | Last write, for TTL and LRU |

## FeedbackEvent

| Field | Type | Notes |
| --- | --- | --- |
| at | number | Timestamp |
| action | `accept` \| `combine` \| `skip` \| `regenerate` | Outcome |
| mode / effort | string | Origin |
| index / count | number | Position and batch size |
| recommended | boolean | First card |
| text / suggestion | string | Base and chosen text |
| weight | number | 3 for a recommended skip, else 1 |

## HotkeyDoc

| Field | Type | Notes |
| --- | --- | --- |
| keys | string[] | Display keys |
| binds | string[]? | Host command binds |
| legend | string | Short label in the panel |
| settings | string | Long description in settings/README |
| group | `complete` \| `navigate` \| `toggle` | Legend row |

## RejectedWord

A normalized word key (`wordKey`) persisted one per line in
`$XDG_STATE_HOME/betterprompt/rejected.txt`; seeded into the session's
suppressed set so it is never corrected again.
