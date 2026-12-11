# Roadmap

Magnetize is an alpha. It is a demo and a portfolio project. It is also a working local tool for a B2B SaaS marketing team that needs on-brand assets without a production designer on every campaign.

The public repo stays MIT. Do not pitch this tree as a hosted product.

## Who it is for

A lean B2B SaaS marketing team. They already have a brand. They drop in a source and need a checked set of assets for the channels they already use.

A source is not only a customer story. It can be notes, a brief, an email, a pasted transcript, or a screenshot the model can read. The app stores text. `story add` accepts pasted text or Markdown. It does not import a `.vtt`, `.srt`, or `.docx` file yet.

## What works now

- Local review at `127.0.0.1`. The server does not post or send.
- Agents edit `plan.md` and `copy.md` only.
- A person approves the exact version in `/review`, then exports. The CLI cannot do either.
- Sample kit and the `magnetize` skill ship in this repo. A real brand kit stays on the machine.

## What is not in this alpha

- No public website, account, or hosted team review.
- No skin compiler. That is v2. It reads a company's existing assets and writes that company's private templates.
- No visual editor on the approval path.
- No PHI screening. The user owns source compliance.

## Monetization

The binary is free. The paid work is the private kit and the campaigns that kit makes possible. There is no seat price in this alpha.

1. **Kit setup.** A B2B SaaS team pays once for a private kit: their templates, tokens, voice, and claim rules. Until the compiler exists, a person builds that kit. The compiler is how that job gets faster. It is not a reason to charge for the app.
2. **Campaign production.** The same team pays again for checked asset sets, or a monthly retainer to run the local loop on their sources. The invoice is the work, not a subscription to Magnetize.
3. **Hosted team review, later.** Multi-user approval is the only subscription worth building. It is post-alpha. Do not sell it now.

A collaborator does not get a cut from this file. If you take a kit or a campaign to a team, agree the split on that engagement. Do not invent a platform fee.

## Collaborate on

- The local review loop and the sample kit.
- A private kit for one real B2B SaaS team, kept out of git.
- The compiler, only after a human says to build v2.

## Do not

- Add a real brand kit to this repo.
- Add a remote, a price page, or a signup until there is a public URL.
- Expand OASIS.
- Treat `src/blueprint.ts` as a feature.