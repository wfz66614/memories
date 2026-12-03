# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **The published package no longer ships `DESIGN.md`.** Moving the file into
  `docs/` put it back into the tarball, because `files` lists the whole `docs`
  directory — contradicting the guarantee in `DESIGN.md` §889. `files` now
  excludes it explicitly (`!docs/DESIGN.md`) and the stale root-level
  `"DESIGN.md"` entry is gone. Package size drops from 105.7 kB to 75.7 kB.

### Changed

- Documentation no longer leaks a private workspace name: the `memory_write`
  tool description, the capture test fixture and the `DESIGN.md` examples now
  use a neutral `acme-web` placeholder. The tool description is sent to the
  model verbatim and ships in the package.
- `CONTRIBUTING.md`: the repository layout points at `docs/DESIGN.md`, and the
  profile link example uses a portable `/absolute/path` instead of a
  Windows-only drive letter.
- `docs/DESIGN.md`: the status line no longer claims the code lives in
  `plugins/dsh-memory/`, and the Electron probe uses a generic install path.

### Tests

- `plugin-smoke.test.mjs` was named "registers 8 tools" while asserting 9.

## [0.2.1] - 2026-12-03

### Fixed

- **Tool schemas were published in an invalid shape.** Every tool's `parameters`
  was a flat field map (`{ text: {...}, title: {...} }`) instead of a JSON Schema
  object, so `title` was read as the JSON Schema `title` keyword and the provider
  rejected the whole request with
  `Invalid schema for function 'memory_write': at '/title': {...} is not of type "string"`.
  All nine tools now publish `{ type: 'object', additionalProperties: false, properties, required }`,
  with field-level `required: true` folded into a root `required: [...]` array.
- **Memory reminders crashed the turn they landed in.** The L3 nudge passed a bare
  string to `agent.inject()`, and the inbox consumer died on
  `Cannot read properties of undefined (reading 'kind')` while reading
  `message.source.kind`. Reminders are now injected as a complete user message
  (`{ id, role, content: [{ type: 'text', text }], source: { kind: 'plugin', plugin: 'dsh-memory' } }`).

### Added

- `assertToolSchema()` and `validateToolSchema()` — schema guards called before
  registration. A malformed tool is now skipped and logged instead of breaking every
  request in the session.
- `test/tool-schema.test.mjs` — locks both historical failure shapes as negative
  cases and asserts the live nine tools are always valid.
- Capture tests for the injection gate: strings, missing `source`, empty `content`
  and non-object payloads are all rejected before reaching the inbox.
- `npm run test:watch`.

### Changed

- `maybeNudge()` now builds its reminder through `buildInjectedMessage()` and
  validates it with `assertInjectableMessage()`; nothing else can reach `agent.inject()`.
- Documented the "`parameters` is sent to the model verbatim" contract in
  `DESIGN.md` §7.1.

## [0.2.0] - 2026-12-02

### Added

- Nine agent tools: `memory_write`, `memory_search`, `memory_get`, `memory_forget`,
  `memory_review`, `memory_link`, `memory_maintain`, `memory_stats`, `memory_export`.
- SQLite (WAL) store with FTS5 trigram indexing plus LIKE fallback for 1–2 character
  CJK queries, and BM25-flavoured ranking blended with retrievability.
- R-only forgetting: a single retrievability formula decides what dims and what gets
  archived; archival is reversible, deletion keeps a snapshot.
- Four capture tiers — L1 explicit, L2 prompt policy, L3 end-of-turn nudge,
  L4 small-model extraction — each individually switchable.
- Scope and visibility model (`secret` / `summary` / `public`) with cross-workspace
  reads that mark foreign hits.
- Deterministic maintenance every 30 minutes (decay scan, exact dedupe, capacity,
  daily backup) and an optional nightly self-review session.
- **Memory** settings page in DSH (Settings → 记忆库) for browsing, searching,
  pinning, archiving, deleting, writing and exporting without going through the agent.
- Local HTTP API under `/dsh-memory/api/*`, loopback-only, same-origin writes.
