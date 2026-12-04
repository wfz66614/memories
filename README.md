# dsh-three-drop-of-water-memory

[![CI](../../actions/workflows/ci.yml/badge.svg?branch=main)](../../actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen.svg)](package.json)

Local, searchable, self-maintaining long-term memory for DSH agents.

A memory here is not a chat log. It is a *confirmed fact* — a preference, a decision,
an agreement — stored locally in SQLite, retrieved by keyword and relation, dimmed by a
single retrievability formula, and tidied up on a schedule. Nothing leaves your machine
except the optional extraction call that goes to your own model.

```text
You:    Remember, this project uses pnpm, not npm.
Agent:  memory_write({ text: "This project uses pnpm, not npm.",
                       tags: ["convention", "tooling"], importance: 80 })

Later, in another session:
You:    What package manager did we settle on?
Agent:  memory_search({ query: "pnpm package-manager convention", allScopes: true })
```

## Why a separate layer

| Layer | Answers | Cost |
| --- | --- | --- |
| Session logs | *what happened*, verbatim | expensive to read back |
| `AGENTS.md` / docs | *what the rules are* | always in context |
| Skills | *how to do it* | procedural only |
| **dsh-three-drop-of-water-memory** | *what has been confirmed* | retrieved on demand, forgets |

Logs are evidence. Memories are leads. The agent is told, in two or three lines of
policy, to verify facts against files before acting on them.

## Features

- **Nine tools** — `memory_write`, `memory_search`, `memory_get`, `memory_forget`,
  `memory_review`, `memory_link`, `memory_maintain`, `memory_stats`, `memory_export`.
- **A settings page** (`Settings → 记忆库`) to browse, search, pin, archive, delete,
  write, import and export without going through the agent. The list paginates,
  sorts by recency / importance, filters by memory strength, and badges every record
  with its current retrievability so "remembered" and "almost forgotten" no longer
  look identical.
- **R-only forgetting.** One retrievability formula — importance, emotional weight,
  recall count, recency — decides what dims. Archived memories are recoverable;
  deleted memories keep a snapshot in `deletions.jsonl`.
- **Four capture tiers**, each switchable: L1 explicit ("remember this"), L2 prompt
  policy, L3 end-of-turn reminders, L4 small-model extraction.
- **Scope and visibility.** `secret` memories never leave their workspace; `summary`
  ones are readable across workspaces and are labelled as foreign when they are.
- **CJK-aware search.** FTS5 trigram for queries of three or more characters, `LIKE`
  fallback for one or two, BM25 ranking blended with retrievability.
- **Scheduled upkeep.** Deterministic maintenance every 30 minutes (decay scan, exact
  dedupe, capacity, daily backup) plus an optional nightly self-review session that
  merges duplicates and promotes core memories.
- **Local only.** SQLite + WAL under `~/.dsh/dsh-three-drop-of-water-memory/<profile>/`. No telemetry, no
  sync, no third-party calls.

## Install

Requires **DSH `0.2.2-rc.3` or newer** and **Node 24** (the DSH desktop app ships its
own runtime).

**From npm** (once published):

```bash
plugin_manager install_bundle target=dsh-three-drop-of-water-memory
```

or in the app: *Plugins → Add plugin*, then enter the package name.

**From this repository:**

```bash
git clone https://github.com/wfz66614/memories.git
```

Then *Plugins → Add plugin* and pick the cloned directory. With an agent, the same
installation is `plugin_manager install_bundle target=/absolute/path/to/memories`.

Manual alternative — point the profile at the clone, in
`~/.dsh/profiles/<profile>/package.json`:

```json
"dsh-three-drop-of-water-memory": "link:/absolute/path/to/memories"
```

Run `pnpm install` in that profile directory, restart DSH, and the nine tools plus the
settings page are available in new sessions.

The plugin starts with an **empty database** on purpose: there is no importer, and it
does not read memories from any other app.

It was renamed from `dsh-memory` (that npm name belongs to an unrelated package); the
schema is unchanged. The data directory now follows the new package name
(`~/.dsh/dsh-three-drop-of-water-memory/<profile>/`), but if a database already exists
at the old `~/.dsh/dsh-memory/<profile>/` path it is reused as-is, so nothing is lost.

**Uninstalling the plugin does not delete your memories.** They stay in
`~/.dsh/dsh-three-drop-of-water-memory/<profile>/` — remove that directory yourself if you want them gone.

## Configuration

Everything is configurable from *Settings → Plugins → dsh-three-drop-of-water-memory* (changes restart the
plugin) or from the `config:` block in `cordis.patch.yml`. The full table — every field,
its default, and what it does — is in **[docs/DETAIL.md](docs/DETAIL.md#配置)**.

The ones people actually change:

| Field | Default | Effect |
| --- | --- | --- |
| `capture.extract` | `true` | L4 small-model extraction; turn off to save tokens |
| `capture.visibility` | `secret` | Whether auto-captured memories stay inside their workspace |
| `decay.archiveBelow` | `0.15` | Retrievability below which a memory is archived |
| `autoReview.enabled` | `true` | Nightly self-review session (costs one session of tokens) |
| `tools.readOnly` | `false` | Expose the tools but forbid writes |
| `backup.retain` | `14` | Days of daily backups to keep |

## Storage

```text
~/.dsh/dsh-three-drop-of-water-memory/<profile>/
  memory.db        SQLite (WAL), FTS5 index
  deletions.jsonl  delete snapshots (last 500)
  backups/         daily VACUUM INTO snapshots (14 days)
  exports/         memory_export output
```

Uninstalling the plugin does **not** delete this directory.

## Development

```bash
npm test          # node --test --test-isolation=none test/*.test.mjs
npm run test:watch
```

Plugin modules are loaded at startup, so **restart DSH after editing `lib/`**. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the layout and for the three rules that have
already caused real incidents (schema shape, message injection, zero dependencies).

## Documentation

- **[docs/DETAIL.md](docs/DETAIL.md)** — the manual: install, every tool, capture tiers,
  decay, cross-workspace behaviour, config reference, known limitations.
- **[docs/DESIGN.md](docs/DESIGN.md)** — design notes: data model, schema, lifecycle,
  trade-offs, and the reasoning behind them.
- **[CHANGELOG.md](CHANGELOG.md)** — release history.

## License

[MIT](LICENSE)
