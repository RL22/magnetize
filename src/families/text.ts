import { type ToHtml } from './shared';

// Text assets are markdown, not HTML.
export const text: ToHtml = ({ values: v }, spec) => {
  const head = v.subject ? [`Subject: ${v.subject}`, ''] : [];
  if (spec.layout === 'launch-release') {
    return [
      ...head,
      v.headline,
      '',
      v.summary,
      '',
      v.bullets,
      '',
      `Availability: ${v.availability}`,
      '',
      v.cta,
      '',
    ].join('\n');
  }
  if (spec.layout === 'changelog-digest') {
    return [
      ...head,
      `[${v.releaseTag}] ${v.capability}`,
      '',
      v.details,
      '',
      `Availability: ${v.availability}`,
      '',
    ].join('\n');
  }
  if (spec.layout === 'case-study') {
    return [
      ...head,
      v.hook,
      '',
      `The challenge: ${v.challenge}`,
      '',
      `What changed: ${v.solution}`,
      '',
      `Result: ${v.stat}`,
      '',
      `"${v.quote}"`,
      '',
      v.cta,
      '',
    ].join('\n');
  }
  return [...head, v.body, ''].join('\n');
};
