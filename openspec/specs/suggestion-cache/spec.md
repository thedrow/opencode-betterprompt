# Suggestion Cache Specification

## Purpose

Serve a completed batch again only for the exact prompt and generation settings that produced it, and let it be expired or cleared.

## Requirements
### Requirement: Completed batches are cached on both sides
The system SHALL keep completed batches in a bounded in-memory LRU in the desktop window and in a disposable sqlite store on the server, keyed by the normalized prompt plus every generation setting that changes the answer (mode, count, hint, terse, effort, model, ordered model chain, paid order, Vale and Harper choices).

#### Scenario: A retyped prompt is served from memory
- **WHEN** a batch was served and the user retypes the same prompt and opens the same mode
- **THEN** the suggestions appear without a spinner and without another `cacheGet` RPC.

#### Scenario: A sqlite hit is served through the ordinary path
- **WHEN** the server store holds a batch for the exact prompt and settings
- **THEN** the panel serves it, labels the batch `cached`, and makes no model call.

### Requirement: The cache never serves a batch for another prompt or order
Both sides SHALL verify the stored prompt and settings before serving, so a batch generated paid-first is never served to a local-first request (or the reverse).

#### Scenario: A changed order is a miss
- **WHEN** the request's model order or paid flag differs from the stored batch's
- **THEN** the cache does not answer and a fresh request is made.

### Requirement: Cache lifetime and invalidation are controlled
The system SHALL expire entries older than `cacheTTL` (0 never expires), SHALL drop stale batches when the effort level or generation settings change, and SHALL let the settings page clear both copies.

#### Scenario: A TTL expiry is a miss
- **WHEN** a cached batch is older than the configured TTL
- **THEN** it is dropped and the request is not served from it.

#### Scenario: Clearing the cache drops the local batches
- **WHEN** the user clicks `Clear cache` in settings
- **THEN** the local in-memory count drops to zero and the clear RPC is sent.

#### Scenario: Clearing the cache empties the server store
- **WHEN** the user clicks `Clear cache` in settings
- **THEN** the server row count drops to zero.
