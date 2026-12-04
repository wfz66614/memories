# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **The settings API moved to its own route.** `/dsh-memory/api/*` became
  `/dsh-three-drop-of-water-memory/api/*`, so a leftover install of the old bundle
  cannot claim the same endpoints and leave the new page talking to the old plugin.

### Fixed

- **The settings page never appeared after the rename.** `client.js` registered its
  ModuleLoader factory as `dsh-memory` while the package had been renamed, and the
  browser resolves that factory by package name — so the client module was never
  loaded. The host side kept working (tools, capture, writes), but Settings had no
  Memory section. The factory id, the section id, the locale namespace and the API
  base now all derive from the package name, and a test asserts that the factory id
  equals `package.json`'s `name`.
- **The data directory still followed the old package name.** The default is now
  `~/.dsh/dsh-three-drop-of-water-memory/<profile>/`; when the legacy
  `~/.dsh/dsh-memory/<profile>/` exists and the new one does not, the legacy path is
  still used, so an existing database is not orphaned.

- **Renamed the package to `dsh-three-drop-of-water-memory`.** The npm name
  `dsh-memory` belongs to an unrelated package, and npm rejects capital letters in
  new package names (so `dsh-threeDropOfWater-memory` itself is not publishable).
  The data directory stays `~/.dsh/dsh-memory/<profile>/` and its schema is
  unchanged, so existing memories need no migration — reinstall the bundle under
  the new name (version 0.2.2) and it reads the same database.

### Fixed

- **The L3 reminder went permanently silent after three nudges.** `capture.maybeNudge`
  kept a lifetime `count` and bailed once it reached `nudgeCooldownTurns`, turning the
  documented "at most one reminder every N turns" cooldown into a hard cap of three
  reminders per agent, forever. Cooldown is now measured in turns only, so a long
  session keeps getting reminded.
- **A plugin-injected reminder shadowed the real user message.** `lastUserMessage()`
  accepted every `user/message` event, including the plugin's own `<system-reminder>`,
  so the next turn's L1/L4 capture ran against the reminder text — L1 could miss a
  genuine "记住…" and L4 could extract the quoted copy instead of what the user said.
  Events whose `source.kind` is `plugin` are now skipped.

- **The settings page silently cut the list at 50 records.** `GET /state` returned
  `items` and nothing else, so a library with 428 records looked like 50 with no
  hint. `state()` now returns `total` / `offset` / `limit` / `hasMore`, the page
  shows `n of total`, and "load more" appends the next page. Search paginates too,
  via a new `offset` argument on `searchMemories`.
- **`detail` disappeared past the 20th record.** `getMemories` caps its id list at
  20; `state()` passed all 50 ids in one call, so items 21–50 came back as summary
  views without `detail`. Ids are now fetched in chunks of 20.
- **A failed request was reported as "no matching records".** The empty branch keyed
  off `stats === null`, so a locked database rendered an empty state. Load failures
  now get their own panel with the underlying message and a retry button, and the
  page keeps the last good list instead of blanking it.
- **Errors were printed twice and upper-cased.** The footer status had
  `text-transform:uppercase`, turning `database is locked` into a shout, and the same
  message appeared both as a banner and in the status line. Action errors and load
  errors are now separate; neither is upper-cased.
- **Search races.** Rapid typing could land an older response last. Requests carry a
  sequence number and stale ones are dropped.
- **Hardcoded Chinese in the English UI.** Maintain and export receipts were built
  from literal Chinese strings. All user-facing text now goes through the locale
  dictionaries with `{placeholder}` interpolation.
- **The published package no longer ships `DESIGN.md`.** Moving the file into
  `docs/` put it back into the tarball, because `files` lists the whole `docs`
  directory — contradicting the guarantee in `DESIGN.md` §889. `files` now
  excludes it explicitly (`!docs/DESIGN.md`) and the stale root-level
  `"DESIGN.md"` entry is gone. Package size drops from 105.7 kB to 75.7 kB.

### Added

- **Retrievability is visible.** Each card shows `R0.62 · fuzzy` with a colour per
  band, plus the `detail` line, so the forgetting curve is no longer invisible.
- **Search shows why a record matched** — keyword reasons, relation reasons, score —
  and highlights the matched terms in the text and detail.
- **Sort, filter, bulk actions.** Sort by recency / created / importance / oldest /
  least-recently-seen; filter by memory strength (`clear` / `fuzzy` / `dim`); select
  several records and archive them at once.
- **Richer write form.** Title, detail, entities, a live "will be written to
  <scope>" note, a target-scope picker, `Ctrl+Enter` to submit and `Esc` to close.
- **Import.** `POST /api/import` plus a file picker accept exported JSONL or JSON,
  reusing `addMemory` so re-importing the same file merges instead of duplicating.
  Import and export now round-trip.
- Engine additions: `listMemories({ minImportance, band })` and
  `searchMemories({ offset })`.

### Changed

- The narrow-window layout no longer pushes each card's index onto its own line and
  no longer indents the action row by 36px.
- `fmtShort` includes the year for records from previous years.
- Visibility options, header chips and sort/band labels are localized instead of
  showing raw enum values or hardcoded English.
- Disabled primary buttons render as outlines rather than a washed-out amber block.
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
