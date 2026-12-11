# Public release rubric

Score each item 0 or full points. Pass mark is 90 of 100. Re-score after each fix pass. Maximum fix loops: 3, then stop and name the miss.

## Identity (20)

- 4 LICENSE is MIT.
- 4 package.json has name, version, description, and license.
- 4 README has install, one story, the review page, the skill, and limits.
- 4 The bin is `magnetize`.
- 4 package.json is not `private`.

## Strip (25)

- 8 Tracked files name no real client, client domain, or home directory.
- 5 The only tracked kit is `brand-kit/sample`.
- 6 No API key, private key, or absolute home path in tracked files.
- 6 The sample wordmark is Magnetize, not the old codename.

## Skill (20)

- 4 `skills/magnetize/SKILL.md` name matches the folder.
- 4 Frontmatter includes `license: MIT`.
- 6 The description says when to use it, and the verb list matches the CLI.
- 6 Links resolve inside this repo, and the skill says not to copy the folder alone.

## Engineering (20)

- 8 `bun test` passes.
- 6 `bunx tsc --noEmit` passes.
- 6 CI runs both, with `bun install --frozen-lockfile`.

## Honesty (15)

- 5 The skin compiler is marked not in this release.
- 5 `src/blueprint.ts` is marked unshipped.
- 5 Printed commands say `magnetize`. `DIALED_*` stays an env name, not the product name.

## Score

2026-12-11, pass 2: 100/100. Threshold is 90.

Evidence: LICENSE is MIT. package.json is 0.1.0, not private, bin is magnetize. README covers install, one story, the skill, and limits. Working tree and history are clean of client names, home paths, and keys. Only brand-kit/sample is tracked. Sample wordmark is Magnetize. Skill frontmatter has license MIT and does not claim create. bun test 448 pass. bunx tsc --noEmit passed. CI uses bun install --frozen-lockfile. Compiler and blueprint are marked unshipped. No editor and no Promote button are claimed. Printed command is magnetize. DIALED_* remains an env name.