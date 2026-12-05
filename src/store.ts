import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type EventInput = {
  type: string;
  person: string;
  agent?: string;
  data?: object;
};

export type Event = EventInput & { id: string; at: string; data: object };

export function writeAtomic(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp.${process.pid}`;
  try {
    writeFileSync(temp, data);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function filePaths(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = prefix + entry.name;
    if (entry.isDirectory()) return filePaths(join(dir, entry.name), path + '/');
    if (entry.isFile()) return [path];
    throw new Error(`Cannot hash non-regular entry: ${path}`);
  });
}

export function hashTree(dir: string): string {
  const hash = createHash('sha256');
  for (const path of filePaths(dir).sort()) {
    const bytes = readFileSync(join(dir, path));
    // Length prefixes keep filenames and file contents unambiguous.
    hash.update(`${Buffer.byteLength(path)}:`).update(path);
    hash.update(`${bytes.length}:`).update(bytes);
  }
  return hash.digest('hex').slice(0, 16);
}

function readLog(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

export function appendEvent(storyDir: string, e: EventInput): { id: string; at: string } {
  mkdirSync(storyDir, { recursive: true });
  const path = join(storyDir, 'events.jsonl');
  const { type, person, agent, data = {} } = e;
  const id = randomUUID();
  const at = new Date().toISOString();
  const line = JSON.stringify({ id, type, person, agent, at, data });
  const log = readLog(path);
  const separator = log && !log.endsWith('\n') ? '\n' : '';
  appendFileSync(path, separator + line + '\n');
  return { id, at };
}

export function readEvents(storyDir: string): Event[] {
  const events: Event[] = [];
  for (const line of readLog(join(storyDir, 'events.jsonl')).split('\n')) {
    if (!line.trim()) continue;
    try {
      const event: Event = JSON.parse(line);
      if (event && typeof event.id === 'string' && typeof event.type === 'string'
        && typeof event.person === 'string' && typeof event.at === 'string'
        && (event.agent === undefined || typeof event.agent === 'string')
        && event.data && typeof event.data === 'object') {
        events.push(event);
      }
    } catch (error) {
      // A torn line can remain between valid entries after the next append.
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return events;
}
