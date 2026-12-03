## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Why

<!-- The bug, the limitation, or the use case. "Refactor" is not a reason on its own. -->

## How to verify

<!-- Steps a reviewer can follow. If it is a bug fix, describe the failure before the change. -->

## Checklist

- [ ] `npm test` passes on Node 24
- [ ] Bug fix includes a test that fails without the fix
- [ ] New behaviour includes a test
- [ ] `CHANGELOG.md` updated under `[Unreleased]`
- [ ] No new runtime dependencies (Node built-ins only)
- [ ] If `parameters` changed: it is a complete JSON Schema built through `input()`
- [ ] If the database schema changed: `SCHEMA_VERSION` bumped with a migration
- [ ] If `agent.inject()` is used: the payload is built by `buildInjectedMessage()` and validated
