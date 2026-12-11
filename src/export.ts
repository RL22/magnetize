// Export approved assets to ~/Downloads. Renders fresh; this is the only rendered copy.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { appendEvent } from './store';
import { readMaterial, storyDir } from './source';
import { readVersion, verifyVersion } from './assemble';
import { approvedAssets } from './state';
import { renderPages, renderPdf } from './preview';
import { layoutMediaGap } from './kit';
import { LABEL } from './families/shared';
import { loadKit, storyKitDir } from './kit';

export function utmLink(link: string, channel: string, storyId: string) {
  const url = new URL(link);
  url.searchParams.set('utm_source', channel);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', storyId);
  return url.toString();
}

// A same-day re-export must not leave files that are no longer approved. Only files our manifest listed go.
function removePrevious(dir: string, storyId: string) {
  const path = join(dir, 'manifest.json');
  if (!existsSync(path)) return;
  const old = JSON.parse(readFileSync(path, 'utf8'));
  if (old.storyId !== storyId) throw new Error(`${dir} holds another export`);
  for (const file of old.assets.flatMap((a: { files: string[] }) => a.files)) rmSync(join(dir, basename(file)), { force: true });
  rmSync(path);
}

// UTM-tags allowed links inside copy; reports whether the copy had one.
function tagLinks(body: string, allowed: string[], channel: string, storyId: string) {
  let found = false;
  const text = body.replace(/https?:\/\/[^\s)\]>"]+/g, (raw) => {
    const url = raw.replace(/[.,;:!?]+$/, '');
    if (!allowed.some((a) => a.replace(/\/$/, '') === url.replace(/\/$/, ''))) return raw;
    found = true;
    return utmLink(url, channel, storyId) + raw.slice(url.length);
  });
  return { text, found };
}

export async function exportStory(root: string, storyId: string, out?: string): Promise<{ dir: string; files: string[] }> {
  const approved = approvedAssets(root, storyId);
  if (!approved.length) throw new Error('nothing is approved yet');
  const base = process.env.DIALED_DOWNLOADS || join(process.env.HOME || homedir(), 'Downloads');
  const dir = out ?? join(base, `${storyId}-${new Date().toLocaleDateString('en-CA')}`);
  const kitDir = storyKitDir(root, storyId);
  for (const { jobId, hash } of approved) {
    // A nulled current hash is never approved. Refuse a missing hash anyway so a stale
    // versions/ directory cannot be shipped in its place.
    if (!hash) throw new Error(`${jobId}: missing version hash`);
    verifyVersion(root, jobId, hash, kitDir);
  }
  mkdirSync(dir, { recursive: true });
  removePrevious(dir, storyId);
  const files: string[] = [];
  const kit = loadKit(kitDir);
  const assets: object[] = [];
  const save = (name: string, data: string | Uint8Array) => {
    writeFileSync(join(dir, name), data);
    files.push(name);
    return name;
  };
  for (const { jobId, hash } of approved) {
    const { spec, resolved } = readVersion(root, jobId, hash);
    // Never ship a card whose layout lost the media it needs.
    const gap = layoutMediaGap(loadKit(kitDir), spec.family, spec.layout);
    if (gap) throw new Error(`${jobId}: layout "${spec.layout}" needs a ${gap.join(' and ')} image in assets/defaults/ · add one, or switch layout`);
    const v = resolved.values;
    const name = `${jobId}-${spec.family}`;
    const written: string[] = [];
    if (spec.family === 'text') {
      const allowed = [kit.config.homeUrl, ...kit.claims.allowedUrls, ...readMaterial(root, storyId).urls];
      const body = tagLinks(v.body, allowed, spec.channel, storyId);
      const link = body.found ? [] : ['', `Link: ${utmLink(allowed[0], spec.channel, storyId)}`];
      written.push(save(`${name}.md`, [...(v.subject ? [`Subject: ${v.subject}`, ''] : []), body.text, ...link, ''].join('\n')));
    } else {
      const pages = await renderPages(root, jobId, hash, kitDir);
      pages.forEach((png, i) => written.push(save(pages.length > 1 ? `${name}-${i + 1}.png` : `${name}.png`, png)));
      // A one-pager is a print deliverable: ship the native-size PDF beside the PNG.
      if (spec.family === 'one-pager') written.push(save(`${name}.pdf`, await renderPdf(root, jobId, hash, kitDir)));
      written.push(save(`${name}.md`, [`Alt text: ${v.altText}`, '', `Link: ${utmLink(v.link, spec.channel, storyId)}`, ''].join('\n')));
    }
    assets.push({ jobId, agent: spec.agent, hash, family: spec.family, channel: spec.channel, files: written });
  }
  // The label and brand-figure sources travel here, not on the assets.
  save('manifest.json', JSON.stringify({ label: LABEL, note: kit.config.footer, brandSources: kit.brandSources, storyId, exportedAt: new Date().toISOString(), assets }, null, 2));
  appendEvent(storyDir(root, storyId), { type: 'story.exported', person: 'local', data: { assets: approved } });
  return { dir, files };
}
