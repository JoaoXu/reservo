// The small part of Markdown that the legal texts in src/legal use: headings
// (## and ###), paragraphs, **bold**, links (http(s) or a path on the same
// host), "- " and "1. "/"1) " lists and pipe tables. Everything is escaped
// first, so a text can't inject markup.
import { escapeHtml, raw, type SafeHtml } from './html.ts';

function inline(s: string): string {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/(?!\/)[^)\s]*)\)/g, '<a href="$2" rel="noopener">$1</a>');
}

const cells = (row: string): string[] => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function renderMarkdown(md: string): SafeHtml {
  const out: string[] = [];
  for (const block of md.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const first = lines[0];
    const h = /^(#{2,3}) (.+)$/.exec(first);
    if (h && lines.length === 1) {
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    } else if (lines.every((l) => l.startsWith('|'))) {
      const [head, , ...body] = lines;
      out.push(`<div class="table-wrap"><table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (lines.every((l) => l.startsWith('- '))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`);
    } else if (lines.every((l) => /^\d+[.)] /.test(l))) {
      const start = parseInt(first, 10);
      out.push(`<ol${start > 1 ? ` start="${start}"` : ''}>${lines.map((l) => `<li>${inline(l.replace(/^\d+[.)] /, ''))}</li>`).join('')}</ol>`);
    } else {
      out.push(`<p>${inline(lines.join(' '))}</p>`);
    }
  }
  return raw(out.join('\n'));
}
