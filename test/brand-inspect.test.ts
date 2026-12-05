import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { inspectBrandHtml } from '../src/brand-inspect';
import { tempRoot } from './helpers';

test('observes bounded static metadata with asserted provenance', async () => {
  const root = tempRoot(), path = join(root, 'page.html');
  const html = '<html><head><meta property="og:site_name" content="Example Company"><meta name="theme-color" content="#123456"><script>throw new Error("not executed")</script><title>Ignored title</title></head></html>';
  writeFileSync(path, html);
  const result = await inspectBrandHtml(path, 'https://example.test/');
  expect(result.source).toMatchObject({ kind: 'user-supplied-html', assertedUrl: 'https://example.test/', sha256: createHash('sha256').update(html).digest('hex') });
  expect(result.candidates).toContainEqual({ field: 'brandName', value: 'Example Company', evidence: 'meta[property="og:site_name"]' });
  expect(result.candidates).toContainEqual({ field: 'primaryColor', value: '#123456', evidence: 'meta[name="theme-color"]' });
});

test('rejects unsafe provenance and oversized input; ignores non-color CSS', async () => {
  const root = tempRoot(), path = join(root, 'page.html');
  writeFileSync(path, '<head><meta name="theme-color" content="url(https://bad.test)"></head>');
  expect((await inspectBrandHtml(path, 'https://example.test/')).candidates).toEqual([]);
  await expect(inspectBrandHtml(path, 'https://user:pass@example.test/')).rejects.toThrow();
  await expect(inspectBrandHtml(path, 'https://example.test/?token=secret')).rejects.toThrow();
  writeFileSync(path, 'x'.repeat(1_048_577));
  await expect(inspectBrandHtml(path, 'https://example.test/')).rejects.toThrow('too large');
});

test('CLI inspects a local file and does not create a brand kit', () => {
  const root = tempRoot(), path = join(root, 'page.html');
  writeFileSync(path, '<head><meta property="og:site_name" content="Example"></head>');
  const result = Bun.spawnSync(['bun', join(import.meta.dir, '../src/cli.ts'), 'brand', 'inspect', '--html', path, '--site', 'https://example.test/'], { env: { ...process.env, DIALED_KIT: 'sample', DIALED_ROOT: root } });
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.toString()).candidates[0].value).toBe('Example');
});
