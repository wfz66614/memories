# Contributing to dsh-three-drop-of-water-memory

Thanks for taking the time to contribute. This document covers the layout, the
local dev loop, and the few rules that have already caused production incidents.

## Requirements

- **Node 24 or newer.** The plugin uses `node:sqlite`, `node:test` with
  `--test-isolation=none`, and other APIs that are not available on Node 22.
  The DSH desktop app ships its own runtime, so `node -v` in your shell may be
  older than the one DSH uses.
- **DSH `0.2.2-rc.3` or newer.**

## Repository layout

```text
index.js            plugin entry: config, tool registration, scheduling
client.js           web client: the "记忆库" settings page
cordis.patch.yml    bundle patch that inserts the plugin
lib/store.js        SQLite schema, migrations, FTS5, backups
lib/engine.js       write / search / forget / review core
lib/tools.js        the nine tool definitions and schema guards
lib/capture.js      capture tiers (L1–L4) and reminder injection
lib/maint.js        decay, dedupe, capacity, daily backup
lib/auto-review.js  optional nightly self-review session
lib/api.js          loopback HTTP API used by the settings page
lib/redact.js       secret scrubbing before writes
test/               node:test suites
docs/DETAIL.md      user-facing manual
docs/DESIGN.md      design notes and data model
```

## Local dev loop

1. Clone the repo anywhere.

2. Point your DSH profile at the clone. In
   `~/.dsh/profiles/<profile>/package.json`, the dependency is a local link:

   ```json
   "dsh-three-drop-of-water-memory": "link:/absolute/path/to/memories"
   ```

   Then run `pnpm install` in that profile directory, or replace the
   `node_modules/dsh-three-drop-of-water-memory` symlink by hand.

3. **Restart DSH.** Plugin modules are loaded into memory at startup — editing
   `lib/*.js` has no effect until the app (or the plugin) is restarted. Disabling
   and re-enabling the plugin from the plugin manager may keep a stale module
   cache, so a full restart is the reliable option.

4. Run the tests:

   ```bash
   npm test
   ```

   The suite uses `node --test --test-isolation=none` and needs the same Node 24
   runtime DSH uses.

## Rules that have already caused incidents

These are not style preferences. Each one shipped a bug that broke real sessions.

### 1. `parameters` must be a complete JSON Schema

```js
// WRONG — the flat map becomes the schema root, and `title` is parsed as the
// JSON Schema `title` keyword; the provider rejects every request with 400.
parameters: {
  text: { type: 'string', required: true },
  title: { type: 'string' },
}

// RIGHT — always go through input(), which wraps the map in
// { type: 'object', additionalProperties: false, properties } and folds
// field-level `required: true` into a root `required: [...]`.
parameters: input({
  text: { type: 'string', required: true },
  title: { type: 'string' },
})
```

`assertToolSchema()` runs before every `register()` call. If it fails, the tool is
skipped and logged with `reason: 'invalid-schema'` — a missing tool, not a dead
conversation. Do not remove that guard.

### 2. Inject only complete messages

`agent.inject()` accepts a message object, not a string. The inbox consumer reads
`message.source.kind` unconditionally, so a bare string throws
`Cannot read properties of undefined (reading 'kind')` and ends the turn.

Use `buildInjectedMessage()` + `assertInjectableMessage()` from `lib/capture.js`.

### 3. No runtime dependencies

The plugin runs inside the DSH runtime and must load with zero install steps.
Use Node built-ins (`node:sqlite`, `node:fs`, `node:zlib`, …) only. Dev-only
tooling is fine, but nothing may be added to `dependencies`.

### 4. Schema changes need a migration

If you touch a table, bump `SCHEMA_VERSION` in `lib/store.js` and add the
migration step. Users have live databases; `DROP TABLE` is not an option.

### 5. Tests clean up after themselves

Every test that opens a store must close the database and remove its temp
directory in a `finally` block. Windows will not delete an open SQLite file, and
a leaked handle makes the suite flaky on CI.

## Commit messages

Conventional Commits, please — `fix:`, `feat:`, `docs:`, `test:`, `chore:`,
`refactor:`. Keep the subject under 72 characters and put the *why* in the body.

## Pull requests

- One logical change per PR.
- `npm test` must pass on Node 24.
- New behaviour needs a test. Bug fixes need a test that fails before the fix.
- Update `CHANGELOG.md` under `[Unreleased]`.

## Reporting bugs

Open an issue with the bug report form. The two things that make a report
actionable immediately:

- the exact error text from the session log (see the form for where to find it),
- whether it reproduces with all other plugins disabled.
