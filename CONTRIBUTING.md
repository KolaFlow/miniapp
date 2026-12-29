# Contributing to KolaFlow Mini App

Thank you for your interest in contributing! This repository contains the open-source frontend, build tool, public contracts, and synthetic demo for KolaFlow Telegram Mini App (Tide · 潮汐).

## Local Setup

Requirements:

- Node.js 26
- Go 1.27+

Run the synthetic local demo:

```bash
pnpm run demo
```

## Verification

Before opening a pull request, run:

```bash
pnpm run build   # Only needed if templates/assets/scripts changed
pnpm run verify  # Runs build:check, Go tests, and Node tests
```

## Pull Request Guidelines

- Keep changes focused and minimal; avoid unrelated edits.
- Do **not** commit real credentials, tokens, user IDs, private links, or proprietary data.
- Keep the frontend zero-build and free of unnecessary external runtime dependencies.
- Update or add tests when changing behavior in `miniapp/` or `internal/`.
- Prefer **Squash and merge** friendly PR titles following Conventional Commits (e.g., `feat:`, `fix:`, `docs:`, `chore:`).
