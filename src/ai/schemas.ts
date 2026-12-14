// What the model may return, as strict JSON Schemas (Structured Outputs):
// every field required, nothing extra, closed lists taken from the theme
// registry. The schema keeps the shape honest; src/ai/validate.ts then checks
// the meaning (does this palette belong to that theme, is this photo ours).
import { DENSITIES, FAMILIES, FAMILY_FONTS, FAMILY_PALETTES } from '../domain/families.ts';
import { SECTION_TYPES } from '../domain/sections.ts';

const str = (max: number) => ({ type: 'string', maxLength: max });
const nullable = (s: Record<string, unknown>) => ({ ...s, type: [s.type as string, 'null'] });
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });

/** Three proposals: the words once, shared, and three designs. */
export const GENERATION_SCHEMA = {
  name: 'site_proposals',
  schema: obj({
    content: obj({
      headline_pt: str(90), headline_en: str(90),
      intro_pt: str(280), intro_en: str(280),
      about_pt: str(700), about_en: str(700),
      cta_pt: str(70), cta_en: str(70),
    }),
    proposals: {
      type: 'array', minItems: 3, maxItems: 3,
      items: obj({
        family: oneOf(FAMILIES), scheme: oneOf(Object.keys(FAMILY_PALETTES)), fontPair: oneOf(Object.keys(FAMILY_FONTS)), density: oneOf(DENSITIES),
        hero: oneOf(['photo', 'type']),
        heroImage: nullable(str(12)),
        why_pt: str(160), why_en: str(160),
      }),
    },
    notes: { type: 'array', maxItems: 4, items: str(200) },
  }),
};

export const EDIT_OPS = ['updateText', 'changeSectionVariant', 'reorderSection', 'setVisible', 'addSection', 'removeSection', 'replaceImage', 'changeFamily', 'changePalette', 'changeFontPair', 'updateSpacing', 'setAccent'] as const;
export type EditOpName = (typeof EDIT_OPS)[number];
/** Small changes to the draft. One flat shape; fields an operation doesn't use are null. */
export const EDIT_SCHEMA = {
  name: 'site_edit',
  schema: obj({
    reply_pt: str(300), reply_en: str(300),
    declined: nullable(str(300)),
    ops: {
      type: 'array', maxItems: 12,
      items: obj({
        op: oneOf(EDIT_OPS),
        sectionId: nullable(str(24)), field: nullable(str(40)), locale: nullable(oneOf(['pt', 'en'])), value: nullable(str(2000)),
        variant: nullable(str(24)), afterId: nullable(str(24)), sectionType: nullable(oneOf(SECTION_TYPES)), imageId: nullable(str(12)),
        family: nullable(oneOf(FAMILIES)), scheme: nullable(str(24)), fontPair: nullable(str(32)), density: nullable(oneOf(DENSITIES)), visible: nullable({ type: 'boolean' }),
      }),
    },
  }),
};

export interface GenerationResult {
  content: Record<'headline_pt' | 'headline_en' | 'intro_pt' | 'intro_en' | 'about_pt' | 'about_en' | 'cta_pt' | 'cta_en', string>;
  proposals: { family: string; scheme: string; fontPair: string; density: string; hero: string; heroImage: string | null; why_pt: string; why_en: string }[];
  notes: string[];
}
export interface EditOp {
  op: EditOpName; sectionId: string | null; field: string | null; locale: 'pt' | 'en' | null; value: string | null;
  variant: string | null; afterId: string | null; sectionType: string | null; imageId: string | null;
  family: string | null; scheme: string | null; fontPair: string | null; density: string | null; visible: boolean | null;
}
export interface EditResult { reply_pt: string; reply_en: string; declined: string | null; ops: EditOp[] }
