import { type ToHtml } from './shared';

// Text assets are markdown, not HTML.
export const text: ToHtml = ({ values: v }) =>
  [...(v.subject ? [`Subject: ${v.subject}`, ''] : []), v.body, ''].join('\n');
