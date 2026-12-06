// Phase 1 voice & lexicon miner: drafts playbooks/voice.md and rules/banned.json from gold-standard samples.

export type VoiceDraft = {
  voiceMarkdown: string;
  bannedRules: {
    patterns: Array<{ label: string; pattern: string; reason: string }>;
  };
  stats: {
    sampleCount: number;
    avgWordsPerSentence: number;
    usesContractions: boolean;
    usesFirstPerson: boolean;
  };
};

const DEFAULT_BANNED: Array<{ label: string; pattern: string; reason: string }> = [
  { label: 'game-changer', pattern: '\\bgame[- ]?changer\\b', reason: 'Generic hype cliché' },
  { label: 'revolutionize', pattern: '\\brevolutioniz(e|ing|ed)\\b', reason: 'Unverified hype claim' },
  { label: 'synergy', pattern: '\\bsynergy\\b', reason: 'Corporate jargon' },
  { label: 'delve', pattern: '\\bdelve\\b', reason: 'AI-sounding filler verb' },
  { label: 'seamless', pattern: '\\bseamless(ly)?\\b', reason: 'Overused marketing cliché' },
];

export function mineVoiceAndLexicon(
  brandName: string,
  samples: string[],
  guideNotes = '',
): VoiceDraft {
  const cleanSamples = samples.map((s) => s.trim()).filter(Boolean);
  const combined = cleanSamples.join('\n\n');
  const sentences = combined
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
  const words = combined.split(/\s+/).filter(Boolean);
  const avgWordsPerSentence = sentences.length ? Math.round(words.length / sentences.length) : 14;
  const usesContractions = /\b(don't|won't|can't|we're|you're|it's|that's|we've)\b/i.test(combined);
  const usesFirstPerson = /\b(we|our|us)\b/i.test(combined);

  const cadence =
    avgWordsPerSentence <= 12
      ? 'Short, punchy sentences (under 12 words on average).'
      : avgWordsPerSentence <= 18
        ? 'Clear, direct sentences (12–18 words on average).'
        : 'Measured, editorial sentences (18+ words on average).';

  const voiceLines = [
    `# ${brandName || 'Brand'} Voice Playbook`,
    '',
    '## Tone & Cadence',
    `- ${cadence}`,
    `- Contractions: ${usesContractions ? 'Use natural contractions (we\'re, don\'t, it\'s).' : 'Prefer full forms over contractions.'}`,
    `- Perspective: ${usesFirstPerson ? 'Speak directly in first-person plural ("we", "our") to the reader ("you").' : 'Keep perspective objective and customer-focused.'}`,
    '',
    '## Guardrails',
    '- Lead with concrete customer outcomes from the source material—never generic hype.',
    '- Never invent numbers, quotes, or certifications not present in the source.',
    '- Keep one core message consistent across linked variants in a set.',
  ];

  if (guideNotes.trim()) {
    voiceLines.push('', '## Brand Guide Notes', guideNotes.trim().slice(0, 2000));
  }

  return {
    voiceMarkdown: voiceLines.join('\n') + '\n',
    bannedRules: { patterns: DEFAULT_BANNED },
    stats: {
      sampleCount: cleanSamples.length,
      avgWordsPerSentence,
      usesContractions,
      usesFirstPerson,
    },
  };
}
