# ADR-20261204-LOADOUT-ALLOWLIST-AND-SANDBOX: Allowlisted tools in an OS sandbox

- **Date:** 2026-12-04
- **Status:** Approved (macOS verified; Linux and Windows untested)
- **Scope:** Architecture, Security

## Context & Problem
The writer needs CLI tools (image, PDF, media) to produce studio-quality assets without shell access to the user's machine.

## Approved Solution
- `loadout.json` lists tools in tiers: core (npm, Bun-compatible), heavy (binaries), mlx (darwin-arm64 only). Only binaries can be `agent: true`.
- `dialed tool <story> <id> [args...]` is the only way an agent runs one. `runTool` refuses unknown, non-agent, missing or wrong-platform tools and `://` arguments, confines path arguments (realpath, symlink-safe), scrubs the environment, and caps time (60 s) and output (1 MB).
- `spawnConfined` runs it under `@anthropic-ai/sandbox-runtime`: no network, home folders unreadable except the allowed folders, writes only to the writer's folder. It fails closed on an unsupported platform; `DIALED_NO_SANDBOX=1` is a development escape hatch.
- `dialed doctor` lists tools and a sandbox row (platform, bubblewrap and socat on Linux, the srt-win install on Windows) and exits 1 when the sandbox is unusable.
- Relaxed safety stays in dev; QA hardens it later. An optional VM or container backend (smolvm, apple/container, microsandbox) is a later step.

## Alternatives Rejected
1. **Path checks only:** a tool could still read or write elsewhere or use the network.
2. **VM first:** heavier; MLX needs the host GPU anyway.
3. **boxd self-host, terminal-mac:** wrong shape (cloud cluster; GUI automation).

## Impacted Files
- `loadout.json`, `src/loadout.ts`, `src/cli.ts`, `src/agents.ts`, `test/loadout.test.ts`, `package.json`
