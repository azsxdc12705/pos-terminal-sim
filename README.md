# pos-terminal-sim

A mock POS (point of sale) terminal server and a one-screen Expo checkout app, built to practice testing payment flows without physical hardware.

## What is in this repo

| Path | What it is |
|---|---|
| `packages/pos-sim` | Mock POS terminal server (Node.js, TypeScript, Fastify, WebSocket, Vitest) |
| `apps/checkout` | One-screen Expo (React Native) checkout app that talks to pos-sim (added later) |
| `docs` | QA documents: test plan, test cases, bug reports, release checklist (added later) |

## Requirements

- Node.js 22.12 or newer (see `.nvmrc`)
- npm 10 or newer

## Getting started

```bash
nvm use
npm install
npm run typecheck
npm test
```

## How this was built

Built with AI-assisted development (Claude Code). I defined the scenarios, test plan, and acceptance criteria, and reviewed and modified the code.

Changes I made myself:

- TODO: list the changes I made by hand
