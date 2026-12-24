import { currentDateOrder, shownDate } from "../utils/dateOrder";
import type { FetalSexMethod, Individual, LifeStatus, Pedigree } from "@pedigree-editor/layout-engine";
import { couplesOf } from "./graph";

/**
 * Pregnancy and pregnancy-loss symbols (NSGC 2008, Bennett et al.):
 *
 *   pregnancy    sex symbol with "P" inside
 *   miscarriage  small triangle (spontaneous abortion)
 *   termination  small triangle with a diagonal slash
 *   stillbirth   sex symbol with a slash and "SB" below
 *   ectopic      small triangle with "ECT" below
 *
 * The geometry here is shared by the React canvas (symbols.tsx) and the SVG
 * exporter so the two renderings match. Coordinates are relative to a
 * size × size box whose top-left corner is (ox, oy).
 */

export const LIFE_STATUS_OPTIONS: { value: LifeStatus; label: string }[] = [
  { value: "pregnancy",   label: "Pregnancy" },
  { value: "miscarriage", label: "Miscarriage" },
  { value: "termination", label: "Termination" },
  { value: "stillbirth",  label: "Stillbirth" },
  { value: "ectopic",     label: "Ectopic pregnancy" },
];

export function lifeStatusLabel(status: LifeStatus): string {
  return LIFE_STATUS_OPTIONS.find(o => o.value === status)?.label ?? status;
}

/** True for the statuses drawn as a small triangle regardless of sex. */
export function usesLossTriangle(status: LifeStatus | undefined): boolean {
  return status === "miscarriage" || status === "termination" || status === "ectopic";
}

/** Short text drawn under the symbol ("SB", "ECT"), or undefined for none. */
export function lifeStatusCaption(status: LifeStatus | undefined): string | undefined {
  if (status === "stillbirth") return "SB";
  if (status === "ectopic")    return "ECT";
  return undefined;
}

/** How the sex of a pregnancy was found: the Person tab's choices and the word drawn after "by". */
export const FETAL_SEX_METHOD_OPTIONS: { value: FetalSexMethod; label: string; short: string }[] = [
  { value: "ultrasound", label: "Ultrasound (US)", short: "US" },
  { value: "cfdna",      label: "Cell-free DNA (cfDNA)", short: "cfDNA" },
  { value: "karyotype",  label: "Karyotype", short: "karyotype" },
];

/**
 * The pregnancy's own text under the symbol, NSGC 2008 Fig. 1: the
 * gestational age ("20 wk"; under "SB" for a stillbirth) of any pregnancy
 * or loss, the sex and how it was found ("female by US", 2022) when that is
 * recorded, and "LMP: date" for a pregnancy. Nothing for someone born, and a
 * stale value left on a person whose status changed is not drawn.
 */
export function pregnancyTexts(ind: Pick<Individual, "lifeStatus" | "gestationalAge" | "lmp" | "sex" | "fetalSexBy">): string[] {
  if (!ind.lifeStatus) return [];
  const out: string[] = [];
  const ga = ind.gestationalAge?.trim();
  if (ga) out.push(ga);
  const by = FETAL_SEX_METHOD_OPTIONS.find(o => o.value === ind.fetalSexBy)?.short;
  if (by && (ind.sex === "male" || ind.sex === "female")) out.push(`${ind.sex} by ${by}`);
  const lmp = ind.lifeStatus === "pregnancy" ? ind.lmp?.trim() : undefined;
  if (lmp) out.push(`LMP: ${shownDate(lmp, currentDateOrder())}`);
  return out;
}

/** Font size (px) of the caption under the symbol. */
export const CAPTION_FONT_SIZE = 9;

/**
 * Vertical space the caption takes below the symbol. Anything drawn under the
 * symbol (tag annotation row, name, DOB) moves down by this much and a gap
 * (`CAPTION_SHIFT` in labelBlock.ts).
 */
export const CAPTION_ROW_HEIGHT = CAPTION_FONT_SIZE + 2;

/** How far (px) under the symbol box the first line of text has its baseline. */
const CAPTION_BASELINE_DROP = 12;

/**
 * Baseline of the caption, measured from the top of the symbol box: where
 * the first line of text under a symbol goes (`TEXT_OFFSET_Y` in
 * labelBlock.ts), leaving a gap between the symbol and a capital letter.
 */
export function captionBaselineY(size: number): number {
  return size + CAPTION_BASELINE_DROP;
}

/** Inset of the loss triangle from the symbol box, as a share of the box. */
const LOSS_TRIANGLE_INSET = 0.2;
/** How far (px) the termination slash reaches past the triangle's corners. */
const LOSS_SLASH_OVERHANG = 3;

/** Inset of the loss triangle from the symbol box, so it reads as "small". */
function triangleInset(size: number): number {
  return size * LOSS_TRIANGLE_INSET;
}

/**
 * Distance from the top of the symbol box down to the top of the drawn
 * symbol. Sibship drops end here so they meet a loss triangle's apex.
 */
export function symbolTopInset(status: LifeStatus | undefined, size: number): number {
  return usesLossTriangle(status) ? triangleInset(size) : 0;
}

/** Width of the white rim round a carrier dot drawn over tag colours. */
export const CARRIER_RIM = 1.5;

/** Centre and radius of the carrier dot in each kind of symbol, as shares of the symbol box. */
const CARRIER_DOT = {
  symbol:    { x: 0.5,  y: 0.5,  r: 0.15 },
  pregnancy: { x: 0.5,  y: 0.74, r: 0.09 },
  loss:      { x: 0.42, y: 0.65, r: 0.08 },
} as const;

/**
 * Carrier dot, relative to the top-left of the symbol box. Centred in a sex
 * symbol; below the "P" of a pregnancy (which then shrinks and moves up, see
 * pregnancyFontSize); in a loss triangle low and left of centre so it stays
 * clear of the termination slash.
 */
export function carrierDot(status: LifeStatus | undefined, size: number, ox = 0, oy = 0): { cx: number; cy: number; r: number } {
  const dot = usesLossTriangle(status) ? CARRIER_DOT.loss : status === "pregnancy" ? CARRIER_DOT.pregnancy : CARRIER_DOT.symbol;
  return { cx: ox + size * dot.x, cy: oy + size * dot.y, r: size * dot.r };
}

/**
 * y of the point a loss triangle's condition sections are cut around. A
 * triangle has a quarter of its area above mid-height, so quarters cut
 * around the middle of the box leave the upper two an eighth each. The cut
 * 1/√2 of the way from the apex to the base halves the area, which makes
 * the four quarters equal; left and right halves are the same either way.
 */
export function lossSectionCentreY(size: number, oy = 0): number {
  const inset = triangleInset(size);
  return oy + inset + (size - 2 * inset) * Math.SQRT1_2;
}

/** Points attribute for the loss triangle (apex up). */
export function lossTrianglePoints(size: number, ox = 0, oy = 0): string {
  const inset = triangleInset(size);
  const cx = ox + size / 2;
  const top = oy + inset, bottom = oy + size - inset;
  return `${cx},${top} ${ox + size - inset},${bottom} ${ox + inset},${bottom}`;
}

/** End points of the termination slash through the loss triangle. */
export function lossSlashEnds(size: number, ox = 0, oy = 0): { x1: number; y1: number; x2: number; y2: number } {
  const inset = triangleInset(size);
  const overhang = LOSS_SLASH_OVERHANG;
  return {
    x1: ox + inset - overhang,        y1: oy + inset - overhang,
    x2: ox + size - inset + overhang, y2: oy + size - inset + overhang,
  };
}

/** Font size of the "P" as a share of the symbol box: alone, and over a carrier dot. */
const PREGNANCY_LETTER_SCALE = 0.5, PREGNANCY_LETTER_SCALE_OVER_DOT = 0.36;
/** Baseline of the "P" over a carrier dot, as a share of the symbol box from its top. */
const PREGNANCY_BASELINE_OVER_DOT = 0.56;
/** How far below the centre of the box the baseline of a centred "P" goes, as a share of its font size. */
const PREGNANCY_BASELINE_DROP = 0.35;

/**
 * Font size (px) of the "P" drawn inside a pregnancy symbol. Smaller when a
 * carrier dot has to fit under it.
 */
export function pregnancyFontSize(size: number, carrier = false): number {
  return size * (carrier ? PREGNANCY_LETTER_SCALE_OVER_DOT : PREGNANCY_LETTER_SCALE);
}

/** Baseline of the "P": centred, or raised above the carrier dot. */
export function pregnancyBaselineY(size: number, oy = 0, carrier = false): number {
  return carrier
    ? oy + size * PREGNANCY_BASELINE_OVER_DOT
    : oy + size / 2 + pregnancyFontSize(size) * PREGNANCY_BASELINE_DROP;
}

// ── The editing rule: a pregnancy or loss has no partner or children ───────

/**
 * Whether the pregnancy and loss choices are closed to this person: someone
 * with a partner or children cannot become a pregnancy or a loss, as one
 * cannot have either (the store refuses both ways). The Person tab and the
 * more menu grey them out with `LIFE_STATUS_LOCKED_TITLE`.
 */
export function lifeStatusLocked(pedigree: Pedigree, individual: Individual): boolean {
  return !individual.lifeStatus && couplesOf(pedigree, individual.id, { donorPairs: true }).length > 0;
}

export const LIFE_STATUS_LOCKED_TITLE = "Not available: this person has a partner or children";
/** Why a pregnancy or loss is offered no partner, and no child. */
export const NO_PARTNER_TITLE = "A pregnancy or pregnancy loss cannot have a partner";
export const NO_CHILDREN_TITLE = "A pregnancy or pregnancy loss cannot have children";
