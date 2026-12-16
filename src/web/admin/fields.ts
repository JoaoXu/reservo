// The editor's forms for sections, built from the section definitions in
// domain/sections.ts: one form per type with no per-type code, plus what the
// editor shows about sections (names, variant names and sketches, one-line
// summaries). Field names are "f.<key>", "f.<key>_pt", "f.<list>.<row>.<key>".
import { html, raw, type SafeHtml } from '../../lib/html.ts';
import type { Locale } from '../../lib/i18n.ts';
import type { Ctx } from '../../http/core.ts';
import { mediaThumbUrl, type Media } from '../../domain/media.ts';
import type { Page } from '../../domain/tenants.ts';
import { SECTION_SPECS, type Field, type Obj, type Section, type SectionType } from '../../domain/sections.ts';
import { mediaPicker } from './media.ts';
import { tr } from './layout.ts';

export interface FormSources {
  media: Media[];
  categories: { name: string; label: string }[];
  staff: { id: string; name: string }[];
  pages: Page[];
}

const LABELS: Record<string, [string, string]> = {
  title: ['Título', 'Title'], kicker: ['Linha acima do título', 'Line above the headline'], headline: ['Frase principal', 'Headline'], intro: ['Introdução', 'Intro'], photo: ['Foto', 'Photo'],
  captions: ['Mostrar descrições por baixo das fotos', 'Show descriptions below photos'],
  photo2: ['Segunda foto (opcional)', 'Second photo (optional)'], openings: ['Mostrar as próximas vagas', 'Show the next free times'],
  note: ['Nota', 'Note'], categories: ['Categorias a mostrar', 'Categories to show'], staff: ['Pessoas a mostrar', 'People to show'],
  body: ['Texto', 'Text'], entries: ['Momentos', 'Moments'], label: ['Ano ou data', 'Year or date'], text: ['Texto', 'Text'],
  photos: ['Fotos', 'Photos'], quote: ['Opinião', 'Review'], name: ['Nome', 'Name'], date: ['Data (opcional)', 'Date (optional)'],
  q: ['Pergunta', 'Question'], a: ['Resposta', 'Answer'], button: ['Texto do botão', 'Button text'], link: ['O botão leva a', 'The button goes to'],
  until: ['Mostrar até', 'Show until'], url: ['Link do YouTube', 'YouTube link'],
};
const ITEMS: Partial<Record<SectionType, [string, string]>> = { reviews: ['Opiniões', 'Reviews'], faq: ['Perguntas', 'Questions'] };

const HINTS: Record<string, [string, string]> = {
  'banner.text': ['Uma frase curta: horário especial, novidade, férias.', 'One short line: special hours, news, holidays.'],
  'banner.until': ['Deixa de aparecer no dia seguinte. Vazio: fica sempre.', 'Stops showing the day after. Empty: always shown.'],
  'reviews.items': ['Só opiniões reais de clientes, com autorização.', 'Only real customers’ words, with their permission.'],
  'hero.headline': ['Vazio: mostra o nome do negócio.', 'Empty: shows the business name.'],
  'services.categories': ['Nenhuma marcada: mostra todas.', 'None ticked: shows all.'],
  'team.staff': ['Ninguém marcado: mostra toda a equipa.', 'Nobody ticked: shows the whole team.'],
  'video.url': ['Um link de youtube.com ou youtu.be.', 'A youtube.com or youtu.be link.'],
};

function label(type: SectionType, key: string, l: Locale): string {
  const pair = key === 'items' ? ITEMS[type] : LABELS[key];
  return pair ? tr(l, pair[0], pair[1]) : key;
}

export function sectionTypeName(type: SectionType, l: Locale): string {
  return tr(l, SECTION_SPECS[type].pt, SECTION_SPECS[type].en);
}

const VARIANTS: Record<string, [string, string]> = {
  'hero.type': ['Só texto', 'Text only'], 'services.rows': ['Linhas', 'Rows'], 'services.tiles': ['Mosaico', 'Tiles'],
  'hero.photo': ['Foto grande', 'Big photo'], 'hero.split': ['Foto ao lado', 'Photo alongside'], 'hero.text': ['Só texto', 'Text only'], 'hero.editorial': ['Revista', 'Magazine'],
  'services.list': ['Lista', 'List'], 'services.cards': ['Cartões', 'Cards'], 'services.board': ['Tabela de preços', 'Price board'],
  'team.grid': ['Fotos em grelha', 'Photo grid'], 'team.list': ['Lista', 'List'],
  'about.text': ['Só texto', 'Text only'], 'about.photo_left': ['Foto à esquerda', 'Photo on the left'], 'about.photo_right': ['Foto à direita', 'Photo on the right'],
  'history.timeline': ['Linha do tempo', 'Timeline'], 'history.alternating': ['Alternado', 'Alternating'],
  'gallery.grid': ['Grelha', 'Grid'], 'gallery.masonry': ['Mosaico', 'Mosaic'], 'gallery.row': ['Fila para deslizar', 'Swipeable row'],
  'reviews.cards': ['Cartões', 'Cards'], 'reviews.quote': ['Citações grandes', 'Large quotes'],
  'faq.accordion': ['Perguntas que abrem', 'Expanding questions'],
  'hours_location.columns': ['Duas colunas', 'Two columns'], 'hours_location.compact': ['Compacto', 'Compact'],
  'text_image.image_left': ['Foto à esquerda', 'Photo on the left'], 'text_image.image_right': ['Foto à direita', 'Photo on the right'],
  'banner.bar': ['Barra no topo do site', 'Bar at the top of the site'], 'banner.block': ['Caixa na página', 'Box on the page'],
  'cta.centred': ['Centrado', 'Centred'], 'cta.split': ['Texto e botão lado a lado', 'Text and button side by side'],
  'video.embed': ['Vídeo', 'Video'],
};

export function variantName(type: SectionType, variant: string, l: Locale): string {
  const v = VARIANTS[`${type}.${variant}`];
  if (v) return tr(l, v[0], v[1]);
  const names: Record<string, [string, string]> = {
    default: ['Padrão', 'Default'], table: ['Tabela', 'Table'], menu: ['Menu', 'Menu'],
    poster: ['Cartaz', 'Poster'], index: ['Índice', 'Index'], spread: ['Dupla página', 'Spread'],
    pairs: ['Pares', 'Pairs'], bento: ['Mosaico', 'Mosaic'], columns: ['Colunas', 'Columns'],
    strip: ['Faixa', 'Strip'], sheet: ['Grelha', 'Grid'],
  };
  const pair = names[variant];
  return pair ? tr(l, pair[0], pair[1]) : variant;
}

/** Says that the layout changed by itself to show a new photo, and where to change it back. */
export function photoLayoutNote(variant: string, l: Locale, where: string): string {
  const name = variantName('hero', variant, l);
  return tr(l, `A disposição mudou para «${name}», para a foto aparecer no site. Pode escolher outra em «${where}».`,
    `The layout changed to “${name}” so the photo shows on the site. You can choose another under “${where}”.`);
}

// --- Sketches: a tiny drawing of each variant (photo blocks, text lines) ---------
type Shape = ['p' | 't' | 'h' | 'b', number, number, number, number?];
const P = (x: number, y: number, w: number, h: number): Shape => ['p', x, y, w, h];
const T = (x: number, y: number, w: number): Shape => ['t', x, y, w];
const H = (x: number, y: number, w: number): Shape => ['h', x, y, w];
const B = (x: number, y: number, w: number, h: number): Shape => ['b', x, y, w, h];
const lines = (x: number, y: number, w: number, n: number): Shape[] => Array.from({ length: n }, (_, i) => T(x, y + i * 4, i === n - 1 ? w * 0.6 : w));

const SKETCHES: Record<string, Shape[]> = {
  'hero.photo': [H(6, 6, 30), T(6, 12, 22), P(6, 18, 52, 18)],
  'hero.split': [H(6, 10, 24), H(6, 15, 18), T(6, 21, 22), T(6, 25, 16), P(36, 4, 22, 32)],
  'hero.text': [H(6, 12, 40), H(6, 18, 30), T(6, 25, 28)],
  'hero.editorial': [P(24, 4, 34, 28), H(6, 14, 34), H(6, 19, 26), T(6, 26, 16)],
  'services.list': [H(6, 5, 20), ...[13, 21, 29].flatMap((y) => [T(6, y, 34), T(48, y, 10)])],
  'services.cards': [H(6, 5, 20), B(6, 12, 24, 10), B(34, 12, 24, 10), B(6, 25, 24, 10), B(34, 25, 24, 10)],
  'services.board': [H(6, 5, 20), B(6, 11, 52, 25), ...[17, 24, 31].flatMap((y) => [T(10, y, 14), ['t', 26, y, 20] as Shape, T(48, y, 6)])],
  'team.grid': [H(6, 5, 18), P(6, 12, 14, 16), P(25, 12, 14, 16), P(44, 12, 14, 16), T(6, 31, 12), T(25, 31, 12), T(44, 31, 12)],
  'team.list': [H(6, 5, 18), P(6, 13, 8, 8), T(17, 14, 20), T(17, 18, 14), P(6, 25, 8, 8), T(17, 26, 20), T(17, 30, 14)],
  'about.text': [H(6, 6, 20), ...lines(6, 14, 50, 5)],
  'about.photo_left': [P(6, 6, 22, 28), H(33, 8, 20), ...lines(33, 15, 25, 4)],
  'about.photo_right': [H(6, 8, 20), ...lines(6, 15, 25, 4), P(36, 6, 22, 28)],
  'history.timeline': [H(6, 5, 20), B(20, 12, 0.5, 24), T(6, 13, 10), T(24, 13, 30), T(6, 22, 10), T(24, 22, 26), T(6, 31, 10), T(24, 31, 30)],
  'history.alternating': [H(6, 5, 20), B(32, 11, 0.5, 26), T(8, 13, 20), T(36, 20, 20), T(8, 27, 20), T(36, 34, 16)],
  'gallery.grid': [H(6, 5, 18), P(6, 12, 16, 11), P(24, 12, 16, 11), P(42, 12, 16, 11), P(6, 25, 16, 11), P(24, 25, 16, 11), P(42, 25, 16, 11)],
  'gallery.masonry': [H(6, 5, 18), P(6, 12, 16, 14), P(24, 12, 16, 9), P(42, 12, 16, 16), P(6, 28, 16, 8), P(24, 23, 16, 13), P(42, 30, 16, 6)],
  'gallery.row': [H(6, 5, 18), P(6, 12, 20, 24), P(29, 12, 20, 24), P(52, 12, 12, 24)],
  'reviews.cards': [H(6, 5, 22), B(6, 12, 24, 22), B(34, 12, 24, 22), T(9, 16, 18), T(9, 20, 14), T(37, 16, 18), T(37, 20, 14)],
  'reviews.quote': [H(6, 5, 22), H(12, 15, 40), H(12, 21, 32), T(24, 29, 16)],
  'faq.accordion': [H(6, 5, 22), ...[13, 20, 27].flatMap((y) => [T(6, y, 40), T(54, y, 4)]), B(6, 34, 52, 0.5)],
  'hours_location.columns': [H(6, 5, 20), T(6, 13, 22), T(6, 18, 18), T(6, 23, 14), ...[13, 17, 21, 25, 29].map((y) => T(36, y, 22))],
  'hours_location.compact': [H(6, 5, 20), T(6, 13, 30), T(6, 19, 52), T(6, 24, 52), T(6, 29, 40)],
  'text_image.image_left': [P(6, 6, 24, 28), H(35, 9, 20), ...lines(35, 16, 23, 3), B(35, 29, 14, 5)],
  'text_image.image_right': [H(6, 9, 20), ...lines(6, 16, 23, 3), B(6, 29, 14, 5), P(34, 6, 24, 28)],
  'banner.bar': [P(0, 0, 64, 7), T(18, 2.5, 28), H(6, 14, 30), T(6, 21, 40), T(6, 26, 30)],
  'banner.block': [H(6, 6, 30), B(6, 14, 52, 12), T(10, 19, 36), T(6, 31, 40)],
  'cta.centred': [B(6, 6, 52, 28), H(18, 13, 28), T(20, 19, 24), P(24, 25, 16, 5)],
  'cta.split': [B(6, 6, 52, 28), H(10, 15, 26), T(10, 21, 20), P(42, 17, 12, 6)],
  'video.embed': [H(6, 5, 18), P(6, 11, 52, 26), ['b', 28, 19, 8, 10] as Shape],
};

// Sections whose photo blocks are the section's own photos (elsewhere a 'p' block is a bar or a button).
const PHOTO_SKETCHES = new Set<SectionType>(['hero', 'about', 'text_image', 'gallery']);
let sketchSeq = 0;
const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * A tiny drawing of a section layout. Given the section's photos (thumbnail URLs),
 * its photo blocks show them, so each layout choice previews the owner's own pictures.
 */
export function variantSketch(type: SectionType, variant: string, photos: string[] = []): SafeHtml {
  const equivalents: Record<string, string> = { type: 'text', tiles: 'cards', rows: 'list', table: 'board', menu: 'list', poster: 'list', index: 'list', spread: 'masonry', pairs: 'grid', bento: 'masonry', columns: 'grid', strip: 'row', sheet: 'grid' };
  const shapes = SKETCHES[`${type}.${variant}`] ?? SKETCHES[`${type}.${equivalents[variant] ?? SECTION_SPECS[type].variants[0]}`] ?? [];
  const own = PHOTO_SKETCHES.has(type) ? photos : [];
  let next = 0;
  const svg = shapes.map(([k, x, y, w, h]) => {
    if (k === 't') return `<rect class="sk-t" x="${x}" y="${y}" width="${w}" height="1.6" rx="0.8"/>`;
    if (k === 'h') return `<rect class="sk-h" x="${x}" y="${y}" width="${w}" height="2.8" rx="1"/>`;
    const url = k === 'p' && own.length ? own[next++ % own.length] : '';
    if (!url) return `<rect class="sk-${k}" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5"/>`;
    const id = `skc${++sketchSeq}`;
    return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5"/></clipPath>`
      + `<image class="sk-img" href="${attr(url)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`;
  }).join('');
  return raw(`<svg class="sketch" viewBox="0 0 64 40" aria-hidden="true" focusable="false"><rect class="sk-bg" width="64" height="40" rx="3"/>${svg}</svg>`);
}

// --- Summaries ---------------------------------------------------------------------
const pick = (d: Obj, key: string, l: Locale): string => {
  const v = d[`${key}_${l}`] || d[`${key}_pt`];
  return typeof v === 'string' ? v : '';
};
const count = (d: Obj, key: string) => (Array.isArray(d[key]) ? (d[key] as unknown[]).length : 0);
const cut = (s: string) => (s.length > 70 ? `${s.slice(0, 68)}…` : s);

/** One line about a section's content, for the list of a page's sections. */
export function sectionSummary(s: Section, l: Locale): string {
  const d = s.data;
  const empty = tr(l, 'Por preencher: ainda não aparece no site', 'To fill in: not shown on the site yet');
  const n = (key: string, pt: string, en: string) => (count(d, key) ? tr(l, `${count(d, key)} ${pt}`, `${count(d, key)} ${en}`) : empty);
  switch (s.type) {
    case 'hero': return cut(pick(d, 'headline', l)) || tr(l, 'Nome do negócio como título', 'Business name as the headline');
    case 'services': return count(d, 'categories') ? tr(l, `${count(d, 'categories')} categorias`, `${count(d, 'categories')} categories`) : tr(l, 'Todos os serviços', 'All services');
    case 'team': return count(d, 'staff') ? tr(l, `${count(d, 'staff')} pessoas`, `${count(d, 'staff')} people`) : tr(l, 'Toda a equipa', 'The whole team');
    case 'about': return cut(pick(d, 'title', l) || pick(d, 'body', l)) || empty;
    case 'history': return n('entries', 'momentos', 'moments');
    case 'gallery': return n('photos', 'fotos', 'photos');
    case 'reviews': return n('items', 'opiniões', 'reviews');
    case 'faq': return n('items', 'perguntas', 'questions');
    case 'hours_location': return tr(l, 'Morada, contactos e horário do negócio', 'The business’s address, contacts and hours');
    case 'text_image': return cut(pick(d, 'title', l) || pick(d, 'body', l)) || empty;
    case 'banner': return pick(d, 'text', l) ? cut(pick(d, 'text', l)) + (typeof d.until === 'string' ? tr(l, ` (até ${d.until})`, ` (until ${d.until})`) : '') : empty;
    case 'cta': return cut(pick(d, 'title', l)) || empty;
    case 'video': return d.url ? cut(pick(d, 'title', l) || String(d.url)) : empty;
  }
}

// --- Form ----------------------------------------------------------------------------
function textInput(f: Extract<Field, { kind: 'text' }>, name: string, value: string, labelText: string, extra: SafeHtml | '' = ''): SafeHtml {
  const big = f.multiline;
  return html`<label>${labelText}${big
    ? html`<textarea name="${name}" rows="${f.max > 600 ? 6 : 3}" maxlength="${f.max}">${value}</textarea>`
    : html`<input name="${name}" value="${value}" maxlength="${f.max}">`}${extra}</label>`;
}

function fieldHtml(ctx: Ctx, type: SectionType, f: Field, prefix: string, d: Obj, src: FormSources): SafeHtml {
  const l = ctx.locale;
  const name = `${prefix}${f.key}`;
  const lab = label(type, f.key, l);
  const hintPair = prefix === 'f.' ? HINTS[`${type}.${f.key}`] : undefined;
  const hint = hintPair ? html`<small>${tr(l, hintPair[0], hintPair[1])}</small>` : '';
  const str = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  switch (f.kind) {
    case 'text':
      if (!f.i18n) return html`<div class="field">${textInput(f, name, str(f.key), lab)}${hint}</div>`;
      return html`<div class="pair">
        ${textInput(f, `${name}_pt`, str(`${f.key}_pt`), `${lab} ${tr(l, '(português)', '(Portuguese)')}`)}
        ${textInput(f, `${name}_en`, str(`${f.key}_en`), `${lab} ${tr(l, '(inglês)', '(English)')}`,
          html`<button type="button" class="linklike js-copy-pt js-only" hidden data-from="${name}_pt" data-to="${name}_en">${tr(l, 'Copiar do português', 'Copy from Portuguese')}</button>`)}
        ${hint}
      </div>`;
    case 'bool':
      return html`<label class="check"><input type="checkbox" name="${name}" ${d[f.key] !== false ? 'checked' : ''}> ${lab}</label>`;
    case 'photo':
      return html`<fieldset><legend>${lab}</legend>${mediaPicker(ctx, name, src.media, str(f.key))}</fieldset>`;
    case 'date':
      return html`<div class="field"><label>${lab}<input type="date" name="${name}" value="${str(f.key)}"></label>${hint}</div>`;
    case 'youtube':
      return html`<div class="field"><label>${lab}<input type="url" name="${name}" value="${str(f.key)}" inputmode="url" placeholder="https://www.youtube.com/watch?v=…"></label>${hint}</div>`;
    case 'link': {
      const v = str(f.key);
      const external = v.startsWith('https:');
      return html`<fieldset><legend>${lab}</legend>
        <select name="${name}">
          <option value="" ${!v ? 'selected' : ''}>${tr(l, 'Sem botão', 'No button')}</option>
          <option value="booking" ${v === 'booking' ? 'selected' : ''}>${tr(l, 'Página de marcação', 'The booking page')}</option>
          ${src.pages.filter((p) => p.slug).map((p) => html`<option value="page:${p.slug}" ${v === `page:${p.slug}` ? 'selected' : ''}>${tr(l, 'Página', 'Page')}: ${p.title_pt}</option>`)}
          <option value="url" ${external ? 'selected' : ''}>${tr(l, 'Outro endereço (https://…)', 'Another address (https://…)')}</option>
        </select>
        <label>${tr(l, 'Endereço, se escolheu “outro”', 'Address, if you chose “another”')}<input type="url" name="${name}_url" value="${external ? v : ''}" placeholder="https://"></label>
      </fieldset>`;
    }
    case 'ids': {
      const chosen = new Set(Array.isArray(d[f.key]) ? (d[f.key] as string[]) : []);
      const opts = f.key === 'staff' ? src.staff.map((p) => ({ value: p.id, text: p.name })) : src.categories.map((c) => ({ value: c.name, text: c.label || tr(l, 'Sem categoria', 'No category') }));
      return html`<fieldset><legend>${lab}</legend>${hint}
        ${opts.map((o) => html`<label class="check"><input type="checkbox" name="${name}[]" value="${o.value}" ${chosen.has(o.value) ? 'checked' : ''}> ${o.text}</label>`)}
      </fieldset>`;
    }
    case 'photos': {
      const current = (Array.isArray(d[f.key]) ? d[f.key] : []) as { file: string; alt_pt?: string; alt_en?: string }[];
      const pos = new Map(current.map((p, i) => [p.file, { ...p, order: i + 1 }]));
      const sorted = [...src.media].sort((a, b) => (pos.get(a.file)?.order ?? 999) - (pos.get(b.file)?.order ?? 999));
      if (!sorted.length) return html`<p class="empty">${tr(l, 'Ainda não há fotos.', 'No photos yet.')} <a href="/admin/media">${tr(l, 'Carregar fotos', 'Upload photos')}</a></p>`;
      return html`<fieldset><legend>${lab}</legend>
        <small>${tr(l, `Marque até ${f.max} e escolha a ordem.`, `Tick up to ${f.max} and choose the order.`)} <a href="/admin/media">${tr(l, 'Carregar mais fotos', 'Upload more photos')}</a></small>
        <ul class="gallery-pick">${sorted.map((m) => {
          const g = pos.get(m.file);
          return html`<li class="media-card"><img src="${mediaThumbUrl(m)}" alt="" loading="lazy">
            <div class="media-meta">
              <label class="check"><input type="checkbox" name="${name}.show.${m.file}" ${g ? 'checked' : ''}> ${tr(l, 'Mostrar', 'Show')}</label>
              <label>${tr(l, 'Ordem', 'Order')}<input type="number" class="order-input" name="${name}.order.${m.file}" min="1" max="99" value="${g?.order ?? ''}"></label>
              <label>${tr(l, 'Descrição (português)', 'Description (Portuguese)')}<input name="${name}.alt_pt.${m.file}" maxlength="140" value="${g?.alt_pt || m.alt_pt}"></label>
              <label>${tr(l, 'Descrição (inglês)', 'Description (English)')}<input name="${name}.alt_en.${m.file}" maxlength="140" value="${g?.alt_en || m.alt_en}"></label>
            </div></li>`;
        })}</ul>
      </fieldset>`;
    }
    case 'list': {
      const rows = (Array.isArray(d[f.key]) ? d[f.key] : []) as Obj[];
      const shown = Math.min(f.max, rows.length + 2);
      return html`<fieldset><legend>${lab}</legend>${hint}
        <small>${tr(l, `Até ${f.max}. Para tirar um, apague os campos; a ordem muda com o número.`, `Up to ${f.max}. To remove one, clear its fields; the number sets the order.`)}</small>
        ${Array.from({ length: shown }, (_, i) => html`<fieldset class="row-item"><legend>${i + 1}</legend>
          <label class="order">${tr(l, 'Ordem', 'Order')}<input type="number" class="order-input" name="${name}.${i}.__order" min="1" max="99" value="${i < rows.length ? i + 1 : ''}"></label>
          ${f.fields.map((sub) => fieldHtml(ctx, type, sub, `${name}.${i}.`, rows[i] ?? {}, src))}
        </fieldset>`)}
      </fieldset>`;
    }
  }
}

/** The form fields for a section's content. */
export function sectionFields(ctx: Ctx, s: Section, src: FormSources, family?: string | null): SafeHtml {
  return html`${SECTION_SPECS[s.type].fields.map((f) => {
    // Keep the preference when switching to a theme that only uses alt text.
    if (f.key === 'captions' && !['editorial', 'linha', 'sereno'].includes(family ?? '')) {
      return html`<input type="hidden" name="f.captions" value="${s.data.captions === false ? '' : 'on'}">`;
    }
    return fieldHtml(ctx, s.type, f, 'f.', s.data, src);
  })}`;
}

function readFields(fields: Field[], body: Record<string, unknown>, prefix: string): Obj {
  const str = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
  const out: Obj = {};
  for (const f of fields) {
    const name = `${prefix}${f.key}`;
    if (f.kind === 'text') {
      for (const k of f.i18n ? [`${f.key}_pt`, `${f.key}_en`] : [f.key]) if (str(`${prefix}${k}`).trim()) out[k] = str(`${prefix}${k}`);
    } else if (f.kind === 'bool') {
      out[f.key] = body[name] === 'on';
    } else if (f.kind === 'photo' || f.kind === 'date' || f.kind === 'youtube') {
      if (str(name).trim()) out[f.key] = str(name).trim();
    } else if (f.kind === 'link') {
      const v = str(name) === 'url' ? str(`${name}_url`).trim() : str(name);
      if (v) out[f.key] = v;
    } else if (f.kind === 'ids') {
      const v = body[name];
      out[f.key] = (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x) => typeof x === 'string');
    } else if (f.kind === 'photos') {
      const shown = Object.keys(body).filter((k) => k.startsWith(`${name}.show.`) && body[k] === 'on').map((k) => k.slice(`${name}.show.`.length));
      out[f.key] = shown
        .map((file, i) => ({ file, i, order: Number(body[`${name}.order.${file}`]) || 999 }))
        .sort((a, b) => a.order - b.order || a.i - b.i)
        .map(({ file }) => ({ file, alt_pt: str(`${name}.alt_pt.${file}`), alt_en: str(`${name}.alt_en.${file}`) }));
    } else {
      const rows: { row: Obj; order: number; i: number }[] = [];
      for (let i = 0; i < f.max + 2; i++) {
        const row = readFields(f.fields, body, `${name}.${i}.`);
        const filled = Object.values(row).some((v) => (typeof v === 'string' ? v.trim() : false));
        if (filled) rows.push({ row, order: Number(body[`${name}.${i}.__order`]) || 999, i });
      }
      out[f.key] = rows.sort((a, b) => a.order - b.order || a.i - b.i).map((r) => r.row);
    }
  }
  return out;
}

/** A section's content from its submitted form (cleaned and checked by checkSection afterwards). */
export function readSectionFields(type: SectionType, body: Record<string, unknown>): Obj {
  return readFields(SECTION_SPECS[type].fields, body, 'f.');
}

/** "data.items[1].quote_pt: required" in the owner's words, with the field's label. */
export function problemText(type: SectionType, p: string, l: Locale): string {
  const m = /^(?:pages\[\d+\]\.sections\[\d+\]\.)?data\.([a-z_]+?)(?:_(pt|en))?(?:\[(\d+)\]\.([a-z_]+?)(?:_(pt|en))?)?: (.*)$/.exec(p);
  if (!m) return p;
  const [, key, lang1, row, sub, lang2, what] = m;
  const lang = lang2 ?? lang1;
  const where = `${label(type, key, l)}${row ? ` ${Number(row) + 1}, ${label(type, sub, l).toLowerCase()}` : ''}${lang ? ` (${lang === 'pt' ? tr(l, 'português', 'Portuguese') : tr(l, 'inglês', 'English')})` : ''}`;
  const reason = what === 'required' ? tr(l, 'falta preencher', 'is required')
    : /^at most (\d+) characters/.test(what) ? tr(l, `no máximo ${what.match(/\d+/)![0]} caracteres`, what)
      : /^at most (\d+)/.test(what) ? tr(l, `no máximo ${what.match(/\d+/)![0]}`, what)
        : /date/.test(what) ? tr(l, 'tem de ser uma data', 'must be a date')
          : /YouTube/.test(what) ? tr(l, 'tem de ser um link do YouTube', 'must be a YouTube link')
            : /booking page/.test(what) ? tr(l, 'tem de ser a marcação, uma página do site ou um endereço https', what)
              : /library/.test(what) ? tr(l, 'tem de ser uma foto da biblioteca', what) : what;
  return `${where}: ${reason}`;
}
