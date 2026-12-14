// «Colar uma lista de preços»: turns a price list pasted from Instagram, a
// note or a WhatsApp message into service rows for the sign-up, by simple
// rules. The person checks the rows before anything is saved, so the rules
// prefer leaving a field to the default over guessing wildly.
//
//   Gel 25€ 60min                 -> Gel, 25 €, 60 min
//   Manicure simples - 12,50 €    -> Manicure simples, 12.50 €, (trade default)
//   Corte + barba 1h 20 euros     -> Corte + barba, 20 €, 60 min
//   Madeixas ........ 45€ (1h30)  -> Madeixas, 45 €, 90 min
//   MÃOS                          -> a category heading for the rows below
import type { PresetService } from './presets.ts';

export interface ParsedService {
  name_pt: string;
  price_eur: number;
  duration_min: number;
  category: string;
  category_en: string;
  /** Whether the duration came from the text (otherwise a default to check). */
  duration_given: boolean;
}

export const MAX_PARSED = 25;

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Durations: «60min», «60 m», «45 minutos», «1h», «1h30», «1 h 30», «1,5h», «2 horas».
const DURATION = /(\d{1,2})(?:[.,](\d))?\s*(?:horas|hora|hrs|hr|h)(?!\p{L})\.?(?:\s*(\d{1,2})(?!\d)(?!\s*(?:€|eur))\s*(?:minutos|mins|min|m)?(?!\p{L}))?|(\d{1,3})\s*(?:minutos|minuto|mins|min|m)(?!\p{L})\.?/iu;
// Prices with a currency mark, before or after the number: «25€», «€ 25», «12,50 eur», «20 euros».
const PRICE = /(?:€\s*(\d{1,4}(?:[.,]\d{1,2})?)(?!\d))|(?:(?<![\d.,])(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:€|eur\b|euros?\b))/i;
const BARE_NUMBER = /(?:^|\s)(\d{1,4}(?:[.,]\d{1,2})?)(?=\s|$)/g;

function minutes(m: RegExpExecArray): number {
  if (m[4]) return Number(m[4]);
  const hours = Number(m[1]) + (m[2] ? Number(m[2]) / 10 : 0);
  return Math.round(hours * 60 + (m[3] ? Number(m[3]) : 0));
}

/** The service name left once price and duration are taken out: no leaders, separators or brackets at the ends. */
function cleanName(s: string): string {
  return s
    .replace(/[([{]\s*[)\]}]/g, ' ')
    .replace(/\.{2,}|…|_{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|•·*>+.,;/]+|[\s\-–—:|•·*.,;/(\[{]+$/g, '')
    .trim()
    .slice(0, 80);
}

/**
 * Parses a pasted price list. Lines with a price become services; lines with
 * text only become category headings when they match one of the trade's
 * categories (by name, ignoring case and accents); other lines are skipped.
 * Durations default to the trade's duration for a service of the same name,
 * else the trade's most common duration.
 */
export function parsePriceList(text: string, preset: PresetService[]): ParsedService[] {
  const categories = [...new Map(preset.map((s) => [s.category, s.category_en])).entries()];
  const byName = new Map(preset.map((s) => [fold(s.name_pt), s]));
  const durations = preset.map((s) => s.duration_min);
  const usual = durations.sort((a, b) => durations.filter((x) => x === b).length - durations.filter((x) => x === a).length)[0] ?? 30;
  let category = categories[0] ?? ['Serviços', 'Services'];
  const out: ParsedService[] = [];

  for (const raw of text.split(/\r?\n/)) {
    if (out.length >= MAX_PARSED) break;
    let line = raw.replace(/\t/g, ' ').trim();
    if (!line) continue;

    let duration: number | null = null;
    const d = DURATION.exec(line);
    if (d) {
      const m = minutes(d);
      if (m >= 5 && m <= 600) duration = m;
      line = line.slice(0, d.index) + ' ' + line.slice(d.index + d[0].length);
    }
    let price: number | null = null;
    const p = PRICE.exec(line);
    if (p) {
      price = Number((p[1] ?? p[2]).replace(',', '.'));
      line = line.slice(0, p.index) + ' ' + line.slice(p.index + p[0].length);
    } else {
      // No currency mark: the last bare number is the price («Gel 25»).
      const bare = [...line.matchAll(BARE_NUMBER)].pop();
      if (bare && bare.index !== undefined) {
        price = Number(bare[1].replace(',', '.'));
        const at = bare.index + bare[0].indexOf(bare[1]);
        line = line.slice(0, at) + ' ' + line.slice(at + bare[1].length);
      }
    }
    const name = cleanName(line);
    if (price === null || !(price >= 0 && price <= 10000)) {
      // A heading: switch category if it names one of the trade's.
      const heading = categories.find(([pt, en]) => fold(pt) === fold(cleanName(raw)) || fold(en) === fold(cleanName(raw)));
      if (heading) category = heading;
      continue;
    }
    if (!name || !/\p{L}/u.test(name)) continue;
    const known = byName.get(fold(name));
    out.push({
      name_pt: name,
      price_eur: Math.round(price * 100) / 100,
      duration_min: duration ?? known?.duration_min ?? usual,
      category: known?.category ?? category[0],
      category_en: known?.category_en ?? category[1],
      duration_given: duration !== null,
    });
  }
  return out;
}
