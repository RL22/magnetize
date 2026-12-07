// Pure, deterministic slot patcher for copy.md sections (## set <name> and ## <jobId>).
// Patches only targeted slots in the target section without modifying sibling sections.

export type SlotPatchScope = 'set' | 'variant';

export type PatchCopyInput = {
  jobId: string;
  setName?: string | null;
  scope: SlotPatchScope;
  updates: Record<string, string>;
};

function formatSlotLines(key: string, value: string): string[] {
  const normalized = value.replace(/\r\n/g, '\n').trim();
  if (!normalized.includes('\n')) return [`${key}: ${normalized}`];
  const parts = normalized.split('\n');
  return [`${key}: ${parts[0]}`, ...parts.slice(1).map((line) => (line ? `  ${line}` : ''))];
}

function isTargetHeading(rawLine: string, scope: SlotPatchScope, jobId: string, setName?: string | null): boolean {
  if (!/^##\s+/.test(rawLine)) return false;
  if (scope === 'set' && setName) {
    const m = /^##\s+set\s+(\S+)/.exec(rawLine);
    return Boolean(m && m[1] === setName);
  }
  if (/^##\s+set\s+/.test(rawLine)) return false;
  const id = rawLine.replace(/^##\s+/, '').split('·')[0].trim();
  return id === jobId;
}

export function patchCopySlots(md: string, input: PatchCopyInput): string {
  const { jobId, setName, scope, updates } = input;
  const entries = Object.entries(updates).filter(([k]) => /^[a-z][A-Za-z0-9]*$/.test(k));
  if (!entries.length) return md;

  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let sectionStart = -1;
  let sectionEnd = lines.length;

  for (let i = 0; i < lines.length; i++) {
    if (sectionStart === -1) {
      if (isTargetHeading(lines[i], scope, jobId, setName)) {
        sectionStart = i;
      }
    } else if (/^##\s+/.test(lines[i])) {
      sectionEnd = i;
      break;
    }
  }

  // If patching a set block that does not exist yet, prepend it before the first section.
  if (sectionStart === -1) {
    if (scope === 'set' && setName) {
      const block = [`## set ${setName}`, ...entries.flatMap(([k, v]) => formatSlotLines(k, v)), ''];
      return [...block, ...lines].join('\n');
    }
    throw new Error(`section "## ${jobId}" not found in copy.md`);
  }

  const updateMap = new Map<string, string>(entries);
  const replaced = new Set<string>();
  const body = lines.slice(sectionStart + 1, sectionEnd);
  const outBody: string[] = [];

  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    const keyMatch = /^([a-z][A-Za-z0-9]*):(?:\s+(.*))?$/.exec(line);
    if (keyMatch && updateMap.has(keyMatch[1])) {
      const key = keyMatch[1];
      outBody.push(...formatSlotLines(key, updateMap.get(key)!));
      replaced.add(key);
      // Skip continuation lines belonging to this slot until next slot key or blank/comment boundary
      while (i + 1 < body.length) {
        const next = body[i + 1];
        if (/^([a-z][A-Za-z0-9]*):/.test(next) || /^<!--/.test(next.trim())) break;
        if (next.trim() === '' || /^ {2}/.test(next)) {
          // Stop before a trailing blank line that separates sections
          if (next.trim() === '' && (i + 2 >= body.length || /^([a-z][A-Za-z0-9]*):/.test(body[i + 2]))) {
            break;
          }
          i++;
        } else {
          break;
        }
      }
    } else {
      outBody.push(line);
    }
  }

  // Append any updated slots that were not yet present in the target section
  const missing = entries.filter(([k]) => !replaced.has(k));
  if (missing.length) {
    let insertAt = outBody.length;
    while (insertAt > 0 && outBody[insertAt - 1].trim() === '') insertAt--;
    const added = missing.flatMap(([k, v]) => formatSlotLines(k, v));
    outBody.splice(insertAt, 0, ...added);
  }

  return [...lines.slice(0, sectionStart + 1), ...outBody, ...lines.slice(sectionEnd)].join('\n');
}
