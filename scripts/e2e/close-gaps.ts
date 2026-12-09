// Closes media-gate deficits: snapshot -> sitemap-ranked discovery -> download -> curate -> re-measure.
// Run: bun scripts/e2e/close-gaps.ts [--kits a,b] [--rounds 3] [--pages 6]
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KITS_DIR, loadKit } from '../../src/kit';
import { mediaGateForKit, type MediaGate } from '../../src/media-gate';
import { discoverMissingMedia, type DiscoverResult } from '../../src/asset-discovery';
import { curateMedia, type CurationReport } from '../../src/media-curate';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? '') : null;
};
// Only the sample kit ships in the repo; pass --kits a,b for local test kits.
const kits = (flag('--kits') ?? 'sample').split(',').map((s) => s.trim()).filter(Boolean);
const rounds = Math.max(1, Math.min(5, Number(flag('--rounds') ?? 3)));
const maxPages = Math.max(1, Math.min(8, Number(flag('--pages') ?? 6)));
const outDir = flag('--out') ?? 'reports/gap-close';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

type RoundRecord = {
  kit: string;
  round: number;
  deficitsBefore: Array<{ role: string; missing: number }>;
  discovery: DiscoverResult;
  curation: CurationReport | null;
  gateAfter: string;
  ok: boolean;
  seconds: number;
};
type KitRecord = { slug: string; backup: string; before: MediaGate; after: MediaGate | null; rounds: RoundRecord[] };

const log = (message: string): void => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
const records: KitRecord[] = [];
mkdirSync(join(outDir, 'backups'), { recursive: true });

for (const slug of kits) {
  const dir = join(KITS_DIR, slug);
  if (!existsSync(join(dir, 'kit.json'))) {
    log(`${slug}: no such kit, skipped`);
    continue;
  }
  const backup = join(outDir, 'backups', `${slug}-${stamp}`);
  cpSync(dir, backup, { recursive: true });
  const before = mediaGateForKit(dir);
  const record: KitRecord = { slug, backup, before, after: null, rounds: [] };
  records.push(record);
  log(`${slug}: start — ${before.summary}`);
  log(`${slug}: snapshot → ${backup}`);

  if (before.ok) {
    record.after = before;
    log(`${slug}: gate already met, nothing to do`);
    continue;
  }

  for (let round = 1; round <= rounds; round++) {
    const started = Date.now();
    const gate = mediaGateForKit(dir);
    if (gate.ok) break;
    const deficits = gate.deficits.map((d) => ({ role: d.role, missing: d.missing }));
    log(`${slug}: round ${round} — missing ${deficits.map((d) => `${d.missing} ${d.role}`).join(', ')}`);

    const discovery = await discoverMissingMedia(dir, gate.deficits, { maxPages });
    log(`${slug}: crawled ${discovery.pages.length} page(s), saved ${discovery.saved}, skipped ${discovery.skipped}${discovery.error ? ` · ${discovery.error}` : ''}`);

    // Reclassifying the existing library is worth one pass even with zero new downloads.
    const shouldCurate = discovery.saved > 0 || round === 1;
    let curation: CurationReport | null = null;
    if (shouldCurate) {
      curation = await curateMedia(dir, { brandName: loadKit(dir).config.brandName });
      log(`${slug}: curation ${curation.ok ? 'ok' : `failed (${curation.error})`} — reviewed ${curation.reviewed}, kept ${curation.kept}, renamed ${curation.renamed.length}, deleted ${curation.deleted.length}`);
    }

    const after = mediaGateForKit(dir);
    record.rounds.push({
      kit: slug,
      round,
      deficitsBefore: deficits,
      discovery,
      curation,
      gateAfter: after.summary,
      ok: after.ok,
      seconds: Math.round((Date.now() - started) / 1000),
    });
    log(`${slug}: after round ${round} — ${after.summary}`);

    if (after.ok) break;
    if (discovery.saved === 0 && round > 1) {
      log(`${slug}: no new media this round, stopping`);
      break;
    }
  }

  record.after = mediaGateForKit(dir);
}

const lines = [
  '# Media gap close',
  '',
  `Run: ${new Date().toISOString()} · kits: ${kits.join(', ')} · rounds ≤ ${rounds} · pages ≤ ${maxPages}`,
  '',
  '| Kit | Before | After | Met | Backup |',
  '| --- | --- | --- | --- | --- |',
];
for (const kit of records) {
  lines.push(`| ${kit.slug} | ${kit.before.summary} | ${kit.after?.summary ?? '—'} | ${kit.after?.ok ? 'yes' : 'no'} | ${kit.backup} |`);
}
lines.push('', '## Rounds', '');
for (const kit of records) {
  for (const round of kit.rounds) {
    lines.push(`### ${kit.slug} · round ${round.round} (${round.seconds}s)`);
    lines.push(`- missing before: ${round.deficitsBefore.map((d) => `${d.missing} ${d.role}`).join(', ') || 'none'}`);
    lines.push(`- discovery: ${round.discovery.pages.length} page(s) · saved ${round.discovery.saved} · skipped ${round.discovery.skipped}${round.discovery.sitemapUrl ? ` · sitemap ${round.discovery.sitemapUrl}` : ''}${round.discovery.error ? ` · error: ${round.discovery.error}` : ''}`);
    if (round.discovery.pages.length) lines.push(`- crawled: ${round.discovery.pages.join(', ')}`);
    if (round.curation) {
      lines.push(`- curation: reviewed ${round.curation.reviewed} · kept ${round.curation.kept} · renamed ${round.curation.renamed.length} · deleted ${round.curation.deleted.length}`);
      if (round.curation.deleted.length) lines.push(`- deleted: ${round.curation.deleted.join(', ')}`);
      if (round.curation.renamed.length) lines.push(`- renamed: ${round.curation.renamed.map((r) => `${r.from} → ${r.to}`).join('; ')}`);
    }
    lines.push(`- gate after: ${round.gateAfter}`);
    lines.push('');
  }
}

const met = records.filter((kit) => kit.after?.ok).length;
lines.push(`**${met}/${records.length} kits met the gate.**`);
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ at: new Date().toISOString(), kits: records }, null, 2) + '\n');
writeFileSync(join(outDir, 'report.md'), lines.join('\n') + '\n');
log(`done — ${met}/${records.length} gates met · report → ${join(outDir, 'report.md')}`);
process.exit(met === records.length ? 0 : 1);