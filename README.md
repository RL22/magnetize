# Magnetize

AI-agent tool that turns one customer story into a checked set of on-brand assets. Agents edit copy. A human approves in the browser.

The binary name is `magnetize`. The CLI usage text still prints `dialed` until a follow-up rename. Do not treat that string as the install name.

## Install

```sh
bun install
```

## One story in, review page out

```sh
bun src/cli.ts story add path/to/story.txt
bun src/cli.ts serve
```

Then open http://127.0.0.1:4790.

`brand-kit/sample` is the only tracked kit. There are no vendored font files. Approval and export are clicks in `/review`, not CLI verbs.
