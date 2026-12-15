// Nothing the model returns is trusted. A result is turned into ordinary site
// configuration here, by the same rules as a manual edit, or it is refused:
// identifiers must exist, photographs must be this business's own, texts may
// not state prices or claims, an edit stays inside the section the owner
// selected, a request about style alone changes nothing but the design, and
// the finished site must pass checkSite. Any palette and font pair works with
// any theme; a theme's own lists are only its preferred ones.
// Services, prices, durations, team, hours, payments and bookings are not in
// the site configuration at all, so no result can change them.
import { DENSITIES, FAMILY_INFO, FAMILY_PALETTES, PAIRS, SCHEMES, familyTheme, isFamily, recommendFamilies, starterScheme, type Density, type Family, type FamilyDesign } from '../domain/families.ts';
import { SECTION_SPECS, SECTION_TYPES, blankSection, type Section, type SectionType } from '../domain/sections.ts';
import { siteVariants, switchFamily } from '../domain/site-edit.ts';
import { MAX_SECTIONS, checkSite, type SiteFields } from '../domain/sites.ts';
import type { SiteConfig } from '../domain/tenants.ts';
import { AiError } from './provider.ts';
import type { EditOp, EditResult, GenerationResult } from './schemas.ts';

/** What the model is told about the business. No prices, no people's names, no customer data. */
export interface Facts {
  name: string; type: string; town: string;
  services: string[]; staff: number;
  /** The business's own photos under short ids; the file names never leave. */
  photos: { alias: string; file: string; portrait: boolean; alt: string }[];
  current: { headline: string; intro: string; about: string };
}
export interface EditScope {
  selected: string | null;
  family: string | null;
  /** The design as it is now, so «darker» or «more space» has a starting point. Null on an older site. */
  design?: FamilyDesign | null;
  /** An older site's colours (it has no palette of ours). */
  colours?: { background?: string; accent?: string };
  sections: { id: string; type: SectionType; variant: string; visible: boolean; variants: readonly string[]; fields: { key: string; pt: string }[]; photoFields: string[] }[];
}

const CLAIMS: [RegExp, string][] = [
  [/€|\beuros?\b|\bEUR\b/i, 'a price'],
  // Portuguese appointment copy uses "a hora" for a time slot. Keep
  // blocking "uma hora", "meia hora", numeric durations and plurals.
  [/\b(?:minutos?|minutes?|horas|hours?|(?<!\ba )hora)\b|\b\d+\s*(?:min[s]?|h(?:rs?)?)\b/i, 'a duration'],
  [/\d\s*%|\bdescontos?\b|\bdiscounts?\b|\bgr[aá]tis\b|\bfree\b|\boferta\b/i, 'an offer'],
  [/\b(?:há|ha|over|more than|mais de)\s+\d+\s+(?:anos|years)\b|\b\d+\s+(?:anos|years)\s+(?:de|of)\b|\b(?:desde|since|est\.?)\s+(?:19|20)\d\d\b|\b(?:19|20)\d\d\b/i, 'a date or years of experience'],
  [/\bn\.?º\s?1\b|\bn[uú]mero um\b|\bnumber one\b|\b(?:a|o|os|as)\s+melhor(?:es)?\b|\bthe best\b|\bpr[eé]mi|\baward|\bcertificad|\bcertified\b|\bdiplom|\blicenciad|\bqualified\b/i, 'a claim'],
  [/\b(?:dep[oó]sitos?|sinal obrigat[oó]rio|mb\s?way|multibanco|cash only|card payments?|deposits?|refundable|reembols[aá]vel|pré-pagamento|prepayment)\b/i, 'a payment condition'],
  [/\b(?:abert[oa]s?|open)\s+(?:todos os dias|ao[s]? (?:domingo|s[aá]bado)|every day|daily|on (?:sundays?|saturdays?)|24)|\b24\s*\/\s*7\b/i, 'opening hours'],
  [/★|\bestrelas\b|\bstars\b|\bavalia[cç][oõ]es\b|\breviews?\b|\bclientes satisfeit/i, 'a review'],
  [/https?:|www\.|@|\+?\d[\d\s]{7,}\d/i, 'a link or contact'],
  [/[<>{}]/, 'markup'],
];
/** Why a text written by the model can't go on a site, or null if it can. */
export function textProblem(v: string): string | null {
  for (const [re, what] of CLAIMS) if (re.test(v)) return what;
  return null;
}

// --- Requests about style alone ----------------------------------------------------------------
// Deliberately cautious: a request counts as style-only when it names a style
// and nothing else. Any word about content, or an unclear request, leaves the
// edit unrestricted. Matched on lower case without accents.
const plain = (v: string): string => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/’/g, "'");
const NOUN = String.raw`(?:textos?|titulos?|subtitulos?|frases?|palavras?|mensage(?:m|ns)|descric(?:ao|oes)|introducao|conteudos?|fotos?|fotografias?|image(?:m|ns)|logotipo|secc?(?:ao|oes)|paginas?|menu|banner|capa|galeria|equipa|historia|testemunhos?|perguntas?|servicos?|tratamentos?|precos?|horarios?|morada|contactos?|nomes?|ordem|mapa|texts?|copy|titles?|headlines?|headings?|subtitles?|words?|wording|messages?|descriptions?|introduction|content|photos?|photographs?|pictures?|images?|logo|sections?|pages?|cover|gallery|team|story|reviews?|testimonials?|questions?|faq|services?|treatments?|prices?|hours|address|contacts?|names?|order|layout|map|video|links?|hero)`;
const VERB = String.raw`(?:adicion\w*|acrescent\w*|inclu\w*|remov\w*|retir\w*|tira\w*|apag\w*|elimin\w*|escond\w*|ocult\w*|mostr\w*|mov(?:e|er|a)|reorden\w*|escrev\w*|escrit\w*|reescrev\w*|traduz\w*|encurt\w*|curt[oa]s?|resum\w*|diz\w*|diga|mencion\w*|refer\w*|destac\w*|destaque|anunci\w*|promo\w*|add|delete|hide|show|reorder|write|writing|rewrite|translate|shorten|shorter|short|longer|summari[sz]e|say\w*|mention\w*|announce\w*)`;
const TRADE = String.raw`(?:cabelos?|unhas?|barbas?|pele|hair|nails?|beards?|skin)`;
const LOOK = String.raw`(?:cor|cores|colou?rs?|fontes?|fonts?|tipos? de letra|letras?|tipografia|typography|paletas?|palettes?|temas?|themes?|estilos?|styles?|espacamento|spacing)`;
const DET = String.raw`(?:(?:o|a|os|as|no|na|nos|nas|em|nada|meus?|minhas?|todos|todas|atual|atuais|the|my|any|all|current|anything|in)\s+)*`;
/** «Sem mudar os textos nem as fotos», "keep the photos": what must stay is not what was asked for. */
const KEEP = new RegExp(String.raw`\b(?:(?:sem|nao)(?: (?:mud\w+|alter\w+|mex\w+|toc\w+|toques?))?|mant(?:em|enha|er|endo)|(?:without|do not|don't|dont|not)(?: (?:chang\w+|touch\w*|alter\w*))?|keep(?:ing)?|leav(?:e|ing))\s+${DET}(?:${NOUN}|${LOOK})\b(?:(?:\s*,\s*|\s+(?:e|ou|nem|and|or)\s+)${DET}(?:${NOUN}|${LOOK})\b)*`, 'g');
/** «A cor dos títulos», "more space between sections", "the headline font": about the colour, the space or the letters, not the words. */
const ATTR_OF = new RegExp(String.raw`\b(cor|cores|colou?rs?|fontes?|fonts?|tipos? de letra|letras?|tipografia|typography|espacamento|spacing|(?:mais|menos) espaco|(?:more|less) space)\s+(?:d[oae]s?|entre|of|for|in|on|between)\s+${DET}${NOUN}\b`, 'g');
const OF_ATTR = new RegExp(String.raw`\b${NOUN}\s+(colou?rs?|fonts?|typefaces?|typography)\b`, 'g');
const CONTENT = new RegExp(String.raw`\b(?:${NOUN}|${VERB}|${TRADE})\b`);
const COLOUR = /\b(?:cor|cores|colou?rs?|paletas?|palettes?|tons|tones|fundos?|backgrounds?|contrastes?|contrast|escur\w*|dark(?:er)?|clar[oa]s?|clarei\w*|light(?:er)?|azu(?:l|is)|verdes?|rosas?|vermelh[oa]s?|pret[oa]s?|branc[oa]s?|beges?|dourad[oa]s?|castanh[oa]s?|cinz\w+|rox[oa]s?|lilas|laranjas?|amarel[oa]s?|blue|green|pink|red|black(?! friday)|white|beige|gold(?:en)?|brown|gr[ae]y|purple|orange|yellow|burgundy)\b|#[0-9a-f]{6}\b/;
const LETTERS = /\b(?:fontes?|fonts?|tipos? de letra|letras?|lettering|tipografias?|typefaces?|typography|serifas?|serif)\b/;
const SPACE = /\b(?:espacament\w*|spacing|espacad[oa]s?|(?:mais|menos) espaco|(?:more|less) space|arejad[oa]s?|airy|airier|compact[oa]?|spacious|roomier|whitespace)\b/;
const WHOLE = /\b(?:temas?|themes?|estilos?|styles?|design|visual|aspeto|aspecto|aparencia|look(?! after)|appearance)\b/;
// Says nothing alone (a text can be elegant too), but next to a style word it asks for more than that one property.
const MOOD = /\b(?:elegan\w+|modern\w*|minimal\w*|lux\w+|premium|clean|sofisticad\w+|sophisticated|classic\w*|vintage|calm[oa]?)\b/;

/** The design operations a style-only request may use, or null when the request is not only about style. */
export function styleOps(request: string): ReadonlySet<string> | null {
  const v = plain(request).replace(KEEP, ' ').replace(ATTR_OF, '$1').replace(OF_ATTR, '$1');
  if (CONTENT.test(v)) return null;
  const ops = new Set<string>();
  if (COLOUR.test(v)) { ops.add('changePalette'); ops.add('setAccent'); }
  if (LETTERS.test(v)) ops.add('changeFontPair');
  if (SPACE.test(v)) ops.add('updateSpacing');
  if (WHOLE.test(v) || (ops.size && MOOD.test(v))) return DESIGN;
  return ops.size ? ops : null;
}
/** Whether the owner said anything about colour, by word, by hex or by the name of one of our palettes. */
function asksForColour(request: string): boolean {
  const v = plain(request);
  return COLOUR.test(v) || SCHEMES.some((k) => [FAMILY_PALETTES[k].pt, FAMILY_PALETTES[k].en].some((name) => new RegExp(`\\b${plain(name)}\\b`).test(v)));
}

const photoFile = (f: Facts, alias: string | null): string | null => (alias ? f.photos.find((p) => p.alias === alias)?.file ?? null : null);
const sectionsOf = (site: SiteConfig): Section[] => site.pages.flatMap((p) => p.sections);
const mapSections = (site: SiteConfig, fn: (s: Section) => Section): SiteConfig => ({ ...site, pages: site.pages.map((p) => ({ ...p, sections: p.sections.map(fn) })) });

export interface Proposal { family: Family; why_pt: string; why_en: string; fields: SiteFields }

/**
 * Three drafts from a generation result, each a complete valid site with the
 * business's own content kept. They never share a theme, and share a palette
 * only when the owner asked for particular colours.
 */
export function buildProposals(cur: SiteFields, r: GenerationResult, f: Facts, request = '', styleOnly = false): { proposals: Proposal[]; notes: string[] } {
  const notes: string[] = [];
  if (!r || !Array.isArray(r.proposals) || r.proposals.length !== 3 || !r.content) throw new AiError('invalid', 'shape');
  const safe = (key: keyof GenerationResult['content']): string => {
    const v = String(r.content[key] ?? '').trim();
    if (!v) return '';
    const bad = textProblem(v);
    if (bad) { notes.push(`${key}: left out (it stated ${bad})`); return ''; }
    return v;
  };
  const text = { headline_pt: safe('headline_pt'), headline_en: safe('headline_en'), intro_pt: safe('intro_pt'), intro_en: safe('intro_en'), about_pt: safe('about_pt'), about_en: safe('about_en'), cta_pt: safe('cta_pt'), cta_en: safe('cta_en') };
  // Three different themes: a repeat or an unknown one is replaced by the next sensible theme.
  const spare = [...recommendFamilies({ type: f.type, photos: f.photos.length, services: f.services.length, staff: f.staff }).map((x) => x.family), ...Object.keys(FAMILY_INFO) as Family[]];
  const used = new Set<Family>(), usedSchemes = new Set<string>();
  const sameColours = asksForColour(request);
  const proposals = r.proposals.map((p): Proposal => {
    let family = isFamily(p.family) && !used.has(p.family) ? p.family : null;
    const replaced = !family;
    if (!family) { family = spare.find((x) => !used.has(x))!; notes.push('a theme was repeated or unknown and was replaced'); }
    used.add(family);
    const info = FAMILY_INFO[family];
    let scheme = SCHEMES.includes(p.scheme) ? p.scheme : starterScheme(family, f.type);
    if (usedSchemes.has(scheme) && !sameColours) {
      // As light or as dark as the one it replaces, from the theme's own palettes if one is free.
      const free = [...info.palettes, ...SCHEMES].filter((k) => !usedSchemes.has(k));
      const { dark } = FAMILY_PALETTES[scheme];
      scheme = free.find((k) => FAMILY_PALETTES[k].dark === dark) ?? free[0];
      notes.push('a palette was repeated and was replaced');
    }
    usedSchemes.add(scheme);
    const pick: Partial<FamilyDesign> = {
      scheme,
      fontPair: PAIRS.includes(p.fontPair) ? p.fontPair : info.fontPairs[0],
      density: (DENSITIES as readonly string[]).includes(p.density) ? (p.density as Density) : 'regular',
    };
    const hero = photoFile(f, p.heroImage);
    if (p.heroImage && !hero) notes.push('a photo that is not in the library was ignored');
    let site = switchFamily(cur.site, family, pick);
    let aboutDone = false, ctaDone = false, heroDone = false;
    // A style proposal may never rewrite content or swap a photograph,
    // even if the provider returns a complete site.
    if (!styleOnly) site = mapSections(site, (s) => {
      const d = { ...s.data };
      const put = (k: string, v: string) => { if (v) d[k] = v; };
      if (s.type === 'hero' && !heroDone) {
        heroDone = true;
        put('headline_pt', text.headline_pt); put('headline_en', text.headline_en); put('intro_pt', text.intro_pt); put('intro_en', text.intro_en);
        if (hero) d.photo = hero;
        const want = p.hero === 'photo' && d.photo ? 'photo' : p.hero === 'type' ? 'type' : s.variant;
        return { ...s, data: d, variant: siteVariants(site, 'hero').includes(want) ? want : s.variant };
      }
      if (s.type === 'about' && !aboutDone) { aboutDone = true; put('body_pt', text.about_pt); put('body_en', text.about_en); return { ...s, data: d }; }
      if (s.type === 'cta' && !ctaDone) { ctaDone = true; put('title_pt', text.cta_pt); put('title_en', text.cta_en); return { ...s, data: d }; }
      return s;
    });
    const checked = checkSite(site);
    if (checked.problems.length) throw new AiError('invalid', 'site rules');
    // A reason written for a theme we replaced would describe the wrong design.
    const why = (v: string, fallback: string) => (v && !replaced && !textProblem(v) ? v.trim() : fallback);
    return { family, why_pt: why(p.why_pt, info.hint_pt), why_en: why(p.why_en, info.hint_en), fields: { ...cur, theme: { ...cur.theme, ...familyTheme(checked.site.design as FamilyDesign) }, site: checked.site } };
  });
  return { proposals, notes };
}

const IN_SECTION = new Set(['updateText', 'changeSectionVariant', 'setVisible', 'replaceImage']);
const DESIGN = new Set(['changeFamily', 'changePalette', 'changeFontPair', 'updateSpacing', 'setAccent']);

/**
 * Applies an edit result to the draft's fields. Operations outside the
 * selected section, beyond a style-only `request`, with unknown identifiers,
 * foreign photos or unsafe text are not applied and are listed in `ignored`.
 * Throws if nothing valid is left to apply or the result breaks the site rules.
 */
export function applyEdit(cur: SiteFields, r: EditResult, f: Facts, selected: string | null, request = ''): { fields: SiteFields; applied: number; ignored: string[] } {
  if (!r || !Array.isArray(r.ops)) throw new AiError('invalid', 'shape');
  const ignored: string[] = [];
  let site = cur.site, applied = 0;
  const skip = (op: EditOp, why: string) => { ignored.push(`${op.op}: ${why}`); };
  const only = styleOps(request);
  // The theme goes first: changing it resets the palette, letters and layouts the other operations set.
  const ops = r.ops.slice(0, 12).sort((a, b) => Number(b.op === 'changeFamily') - Number(a.op === 'changeFamily'));
  for (const op of ops) {
    const sec = op.sectionId ? sectionsOf(site).find((s) => s.id === op.sectionId) : undefined;
    if (selected && (!IN_SECTION.has(op.op) || op.sectionId !== selected)) { skip(op, 'outside the selected section'); continue; }
    // An older site needs a theme before it can take a palette or letters.
    if (only && !only.has(op.op) && !(op.op === 'changeFamily' && !site.design.family)) { skip(op, 'not part of this style request'); continue; }
    if (IN_SECTION.has(op.op) || op.op === 'reorderSection' || op.op === 'removeSection') { if (!sec) { skip(op, 'unknown section'); continue; } }
    const spec = sec ? SECTION_SPECS[sec.type] : null;
    const set = (id: string, fn: (s: Section) => Section) => { site = mapSections(site, (s) => (s.id === id ? fn(s) : s)); applied++; };
    switch (op.op) {
      case 'updateText': {
        const field = spec!.fields.find((x) => x.key === op.field && x.kind === 'text') as { key: string; i18n?: boolean; max?: number } | undefined;
        const value = (op.value ?? '').trim();
        if (!field || !op.locale) { skip(op, 'not a text field of this section'); break; }
        if (!field.i18n && op.locale !== 'pt') { skip(op, 'this field has one language'); break; }
        const bad = textProblem(value);
        if (bad) { skip(op, `the text stated ${bad}`); break; }
        if (field.max && value.length > field.max) { skip(op, 'too long'); break; }
        set(sec!.id, (s) => ({ ...s, data: { ...s.data, [field.i18n ? `${field.key}_${op.locale}` : field.key]: value } }));
        break;
      }
      case 'changeSectionVariant':
        if (!op.variant || !siteVariants(site, sec!.type).includes(op.variant)) { skip(op, 'unknown layout'); break; }
        set(sec!.id, (s) => ({ ...s, variant: op.variant! }));
        break;
      case 'setVisible':
        if (typeof op.visible !== 'boolean') { skip(op, 'no value'); break; }
        if (!op.visible && sec!.type === 'services') { skip(op, 'the services section stays visible'); break; }
        set(sec!.id, (s) => ({ ...s, visible: op.visible! }));
        break;
      case 'replaceImage': {
        const field = spec!.fields.find((x) => x.key === op.field && x.kind === 'photo');
        const file = photoFile(f, op.imageId);
        if (!field) { skip(op, 'not a photo field of this section'); break; }
        if (!file) { skip(op, 'not a photo of this business'); break; }
        set(sec!.id, (s) => ({ ...s, data: { ...s.data, [field.key]: file } }));
        break;
      }
      case 'reorderSection': {
        const page = site.pages.find((p) => p.sections.some((s) => s.id === sec!.id))!;
        const rest = page.sections.filter((s) => s.id !== sec!.id);
        const at = op.afterId ? rest.findIndex((s) => s.id === op.afterId) + 1 : 0;
        if (op.afterId && at === 0) { skip(op, 'unknown position'); break; }
        site = { ...site, pages: site.pages.map((p) => (p === page ? { ...p, sections: [...rest.slice(0, at), sec!, ...rest.slice(at)] } : p)) };
        applied++;
        break;
      }
      case 'removeSection':
        // The services list is how customers book: it can be hidden by the owner, never removed by a model.
        if (sec!.type === 'services') { skip(op, 'the services section stays'); break; }
        site = { ...site, pages: site.pages.map((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== sec!.id) })) };
        applied++;
        break;
      case 'addSection': {
        const type = op.sectionType as SectionType;
        const page = site.pages[0];
        if (!(SECTION_TYPES as readonly string[]).includes(type) || page.sections.length >= MAX_SECTIONS || (type === 'hero' && page.sections.some((s) => s.type === 'hero'))) { skip(op, 'cannot add this section'); break; }
        const at = op.afterId ? page.sections.findIndex((s) => s.id === op.afterId) + 1 : page.sections.length;
        if (op.afterId && at === 0) { skip(op, 'unknown position'); break; }
        const fresh = { ...blankSection(type), variant: siteVariants(site, type)[0] };
        site = { ...site, pages: site.pages.map((p, i) => (i === 0 ? { ...p, sections: [...p.sections.slice(0, at), fresh, ...p.sections.slice(at)] } : p)) };
        applied++;
        break;
      }
      default: {
        if (!DESIGN.has(op.op)) { skip(op, 'unknown operation'); break; }
        const now = site.design.family ?? null;
        const family = op.op === 'changeFamily' ? (isFamily(op.family) ? op.family : null) : now;
        if (!family) { skip(op, op.op === 'changeFamily' ? 'unknown theme' : 'choose a theme first'); break; }
        const pick: Partial<FamilyDesign> = {};
        if (op.op === 'changePalette') { if (!op.scheme || !SCHEMES.includes(op.scheme)) { skip(op, 'unknown palette'); break; } pick.scheme = op.scheme; }
        if (op.op === 'changeFontPair') { if (!op.fontPair || !PAIRS.includes(op.fontPair)) { skip(op, 'unknown font pair'); break; } pick.fontPair = op.fontPair; }
        if (op.op === 'updateSpacing') { if (!op.density || !(DENSITIES as readonly string[]).includes(op.density)) { skip(op, 'unknown spacing'); break; } pick.density = op.density as Density; }
        if (op.op === 'setAccent') { if (!/^#[0-9a-f]{6}$/i.test(op.value ?? '')) { skip(op, 'not a colour'); break; } pick.accent = op.value!.toLowerCase(); }
        site = switchFamily(site, family, pick);
        applied++;
      }
    }
  }
  if (!applied) throw new AiError('invalid', ignored[0] ?? 'nothing to apply');
  const checked = checkSite(site);
  if (checked.problems.length) throw new AiError('invalid', 'site rules');
  const theme = checked.site.design.family ? { ...cur.theme, ...familyTheme(checked.site.design as FamilyDesign) } : cur.theme;
  return { fields: { ...cur, theme, site: checked.site }, applied, ignored };
}
