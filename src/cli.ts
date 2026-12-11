#!/usr/bin/env bun
// magnetize CLI. No verb approves, confirms, accepts or exports: those are clicks in the review page.
import { strictClaims } from './policy';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { addCandidate, addStory, isConfirmed, readMaterial } from './source';
import { run } from './run';
import { listStoryIds, storyAssets } from './state';
import { serve } from './serve';
import { runBridge } from './bridge';
import { formatStats, stats } from './stats';
import { checkKit, newKit } from './kit-tools';
import { DEFAULT_KIT_DIR, KITS_DIR, resolveKitDir } from './kit';
import { initBrandKit, type BrandInputs } from './onboarding';
import { inspectBrandHtml } from './brand-inspect';
import { doctor, formatDoctor, formatReviewerRows, runTool, sandboxStatus } from './loadout';
import { agentDir } from './run';
import { storyDir } from './source';

const PKG = resolve(import.meta.dir, '..');
const root = process.env.DIALED_ROOT || join(PKG, 'data');
const LABEL = 'Unofficial concept';
const SLASH_VERBS = ['ingest', 'shape', 'next', 'draft', 'vary', 'sharpen', 'distill', 'clarify', 'tailor', 'adapt', 'check', 'critique', 'preview', 'export', 'stats', 'canon'];
const USAGE = `magnetize (${LABEL})
usage: magnetize [brand inspect --html <file> --site <https-url> | init <name> [--brand <name>] [--site <https-url>] [--primary <hex>] [--logo <png>] | create "<request>" | create --stdin | create --file <request.json> | serve | story add <file|-> | candidate <story> "<text>" | run <story> | kit new <name> | kit check [name] | kit add <kit> <file> --as <role> | kit import <kit> <dir> | kit guide <kit> <file|https-url> | review <story> [claude|codex] | doctor | tool <story> <id> [args...] | stats | pin <verb>]`;

class Usage extends Error {}
const fail = (message: string): never => { throw new Error(message); };

function inbox() {
  const ids = listStoryIds(root);
  const lines = [`magnetize inbox · ${LABEL}`, ''];
  if (!ids.length) lines.push('no stories yet', 'next: magnetize story add <file>');
  for (const id of ids) {
    const assets = storyAssets(root, id);
    const approved = assets.filter((a) => a.approved).length;
    const confirmed = isConfirmed(root, id) || !strictClaims();
    const next = !confirmed ? 'open the review page and confirm the story'
      : !assets.length ? `magnetize run ${id}`
      : approved < assets.length ? 'review and approve in the review page'
      : 'export from the review page';
    lines.push(`${id} · ${confirmed ? 'confirmed' : 'not confirmed'} · ${assets.length} assets · ${approved} approved · next: ${next}`);
  }
  if (ids.length) lines.push('', 'review page: magnetize serve');
  return lines.join('\n');
}

async function main(argv: string[]): Promise<number> {
  const [verb, ...rest] = argv;
  const headless = !!process.env.DIALED_AGENT;
  if (headless && verb === 'kit' && !['add', 'guide', 'check'].includes(rest[0] ?? '')) fail(`"kit ${rest[0] ?? ''}" is not allowed for agents; only kit add, guide and check`);
  if (headless && verb !== 'run' && verb !== 'kit' && verb !== 'candidate' && verb !== 'create' && verb !== 'tool') fail(`"${verb ?? ''}" is not allowed for agents; only run, candidate, create, tool and kit`);
  switch (verb) {
    case undefined:
      console.log(inbox());
      return 0;
    case 'brand': {
      if (rest.length !== 5 || rest[0] !== 'inspect' || rest[1] !== '--html' || rest[3] !== '--site') throw new Usage();
      console.log(JSON.stringify(await inspectBrandHtml(rest[2], rest[4]), null, 2));
      return 0;
    }
    case 'init': {
      const [name] = rest;
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) throw new Usage();
      const flags: Record<string, keyof BrandInputs> = { '--brand': 'brandName', '--site': 'site', '--primary': 'primary', '--logo': 'logo' };
      const input: BrandInputs = {};
      for (let i = 1; i < rest.length; i += 2) {
        const key = flags[rest[i]], value = rest[i + 1];
        if (!Object.hasOwn(flags, rest[i]) || !key || !value || Object.hasOwn(input, key)) throw new Usage();
        input[key] = value;
      }
      const kits = process.env.DIALED_BRAND_KITS_DIR || KITS_DIR;
      const dir = join(kits, name);
      if (existsSync(dir)) {
        if (Object.keys(input).length) return fail('brand kit already exists; onboarding does not overwrite it');
        const problems = checkKit(dir);
        if (problems.length) return fail(`existing brand kit needs attention: ${problems.join('; ')}`);
        console.log(`brand kit already exists: ${dir}\nnext: edit its placeholder brand details`);
      } else {
        initBrandKit(name, input, kits);
        console.log(`created starter brand kit: ${dir}\nURL and assets were not automatically analyzed; review and replace remaining sample details.`);
      }
      return 0;
    }
    case 'bridge': {
      const target = rest[0];
      if (target !== 'onboarding' && target !== 'review') throw new Usage();
      const storyId = rest[1];
      const submission = await runBridge({
        root,
        route: target === 'onboarding' ? '/onboarding' : '/review',
        storyId,
        onReady(url) { console.error(`Magnetize browser bridge open: ${url}`); },
      });
      console.log(JSON.stringify(submission, null, 2));
      return 0;
    }
    case 'serve': {
      const server = serve(root, 4790);
      console.log(`${LABEL} · review page: ${server.url}`);
      const stop = async () => { await server.stop(); process.exit(0); };
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
      process.on('SIGHUP', stop);
      await new Promise(() => {});
      return 0;
    }
    case 'story': {
      if (rest[0] !== 'add' || !rest[1]) throw new Usage();
      const file = rest[1];
      let text: string;
      if (file === '-') text = await Bun.stdin.text();
      else if (existsSync(file)) text = readFileSync(file, 'utf8');
      else return fail(`no such file: ${file}`);
      const { storyId, material } = addStory(root, process.env.USER || 'local', { text, filename: file === '-' ? undefined : basename(file) });
      console.log(`added ${storyId} · ${material.numbers.length} numbers · ${material.quotes.length} quotes\nnext: magnetize serve, then confirm in the review page`);
      return 0;
    }
    case 'candidate': {
      if (!rest[0] || !rest[1]) throw new Usage();
      const r = addCandidate(root, rest[0], rest[1]);
      if (!r.id) return fail(`not found in the story text: ${rest[1]}`);
      console.log(`added ${r.id}`);
      return 0;
    }
    case 'run': {
      if (!rest[0]) throw new Usage();
      readMaterial(root, rest[0]);
      const result = run(root, rest[0], process.env.DIALED_AGENT || 'claude');
      console.log(result.out);
      return result.exit;
    }
    case 'kit': {
      const [action, name] = rest;
      if (action === 'new' && name) {
        const dir = newKit(name);
        console.log(`created ${dir} from the sample kit\nedit: kit.json, tokens.json, theme.css, assets/ (tokens) · rules/, sources/ (rules) · templates/, styles/ (templates) · playbooks/ (playbooks)\nnext: magnetize kit check ${name}, then DIALED_KIT=${name} magnetize serve`);
        return 0;
      }
      if (action === 'add') {
        // magnetize kit add <kit> <file> --as brand-asset|default-image|template|one-off|skip [--key <image-key>]
        const [, kitName, file, ...flags] = rest;
        const { kitAdd, ROLES } = await import('./kit-add');
        const as = flags[0] === '--as' ? flags[1] : undefined, key = flags[2] === '--key' ? flags[3] : undefined;
        if (!kitName || !file || !as || !(ROLES as readonly string[]).includes(as)) throw new Usage();
        const r = kitAdd(resolveKitDir(kitName), file, as as (typeof ROLES)[number], { key });
        console.log(r.note);
        return 0;
      }
      if (action === 'import') {
        // magnetize kit import <kit> <dir>: asks per file on a terminal; with no terminal, lists files and the kit add line for each.
        const [, kitName, from] = rest;
        if (!kitName || !from) throw new Usage();
        const { kitImport } = await import('./kit-add');
        console.log(await kitImport(resolveKitDir(kitName), from));
        return 0;
      }
      if (action === 'guide') {
        // magnetize kit guide <kit> <file|https-url>: saves the brand or style guide text to sources/guide.md in the kit.
        const [, kitName, src] = rest;
        if (!kitName || !src) throw new Usage();
        const { kitGuide } = await import('./kit-guide');
        const r = await kitGuide(resolveKitDir(kitName), src);
        console.log(`saved ${r.file} · ${r.chars} characters\nnext: read it, then set tokens, rules and playbooks/voice.md in the kit`);
        return 0;
      }
      if (action !== 'check') throw new Usage();
      const dir = name ? resolveKitDir(name) : DEFAULT_KIT_DIR;
      const problems = checkKit(dir);
      console.log(problems.length ? problems.join('\n') : `ok: ${dir} has tokens, rules, templates and playbooks`);
      return problems.length ? 1 : 0;
    }
    case 'doctor': {
      const rows = doctor();
      console.log(formatDoctor(rows));
      const { probeProviders } = await import('./reviewer-detect');
      console.log(formatReviewerRows(await probeProviders()));
      return rows.some((r) => !r.ok && r.tool.tier !== 'mlx') || !sandboxStatus().ok ? 1 : 0;
    }
    case 'tool': {
      // magnetize tool <story> <id> [args...]: runs an allowlisted loadout binary inside the writer's own folders.
      const [storyId, id, ...args] = rest;
      if (!storyId || !id) throw new Usage();
      readMaterial(root, storyId);
      const agent = process.env.DIALED_AGENT || 'claude';
      const cwd = agentDir(root, storyId, agent);
      mkdirSync(cwd, { recursive: true });
      const r = await runTool(id, args, { cwd, allowed: [cwd, storyDir(root, storyId)] });
      process.stdout.write(r.stdout);
      process.stderr.write(r.stderr);
      return r.code;
    }
    case 'review': {
      // magnetize review <story> [claude|codex]: run the advisory second opinion now.
      const [storyId, agent = 'claude'] = rest;
      if (!storyId || !['claude', 'codex'].includes(agent)) throw new Usage();
      readMaterial(root, storyId);
      const { runReview } = await import('./reviewer');
      const r = await runReview(root, storyId, agent as 'claude' | 'codex');
      console.log(r.status === 'ok' ? `${r.reviewer} reviewed ${agent}'s copy · ${r.findings.length} suggestions (advisory; you decide in the review page)` : `review unavailable: ${r.reason}`);
      for (const f of r.findings) console.log(`${f.jobId}\t${f.slot}\t${f.kind}\t${f.message}`);
      return 0;
    }
    case 'stats':
      console.log(formatStats(stats(root)));
      return 0;
    case 'pin': {
      const name = rest[0];
      if (!name || !SLASH_VERBS.includes(name)) return fail(`pin takes one of: ${SLASH_VERBS.join(', ')}`);
      const path = join(process.cwd(), '.claude/commands', `${name}.md`);
      if (existsSync(path)) return fail(`${path} already exists; not overwritten`);
      mkdirSync(join(process.cwd(), '.claude/commands'), { recursive: true });
      writeFileSync(path, `/magnetize ${name} $ARGUMENTS\n`);
      console.log(`wrote ${path}`);
      return 0;
    }
    default:
      throw new Usage();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  if (e instanceof Usage) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    console.error(`error: ${(e as Error).message.split('\n')[0]}`);
    process.exitCode = 1;
  }
}
