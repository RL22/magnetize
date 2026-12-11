# Magnetize

AI-agent tool that turns one customer story into a checked set of on-brand assets. Agents edit copy. A human approves in the browser.

Version 0.1.0. This is an alpha. The command name is `magnetize` (`bun src/cli.ts`, or the `magnetize` bin after install).

Collaborators: read [ROADMAP.md](ROADMAP.md) before proposing a paid plan.

Product page: https://rl22.github.io/magnetize/

## Install

```sh
bun install
```

The agent skill is `skills/magnetize`. Open this repo and work in it. Do not copy that folder alone into a skill library. The skill calls the `magnetize` binary and links to `agents/`.

## One story in, review page out

```sh
bun src/cli.ts story add path/to/story.txt
bun src/cli.ts serve
```

Then open http://127.0.0.1:4790.

## Limits

- The server binds `127.0.0.1`. It does not post or send.
- Approval and export are clicks in `/review`, not CLI verbs.
- `brand-kit/sample` is the only tracked kit. Do not commit a real brand kit.
- No font files are vendored. A family with no https URL falls back to the system font.
- The skin compiler is not in this release.
- `src/blueprint.ts` is unshipped. Review and export do not use it.
- Kit selection uses the env name `DIALED_KIT`. That name is kept.