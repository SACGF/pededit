import { kinshipCoefficients } from "@pedigree-editor/layout-engine";
import type { KinshipCoefficients, Pedigree } from "@pedigree-editor/layout-engine";
import { wholePedigree } from "./collapse";
import { couplesOf, partnerIn } from "./graph";
import { ordinal } from "../utils/text";

/**
 * Relatedness shown in the edit panel: how to write a coefficient, the
 * degree of relationship it corresponds to, and what there is to say about
 * one person. Framework-free; the numbers come from the layout engine's
 * `kinshipCoefficients`.
 */

/**
 * What kinship is computed from, as a string: each person's id, sex and
 * adoption, each couple's partners and twin sets, and who their children
 * are. Two pedigrees with the same key have the same coefficients, since
 * `kinshipCoefficients` reads nothing else (`relatedness.test.ts` checks
 * every field it does read changes the key).
 */
export function kinshipKey(pedigree: Pedigree): string {
  return JSON.stringify([
    pedigree.individuals.map(i => [i.id, i.sex, i.adopted === "in"]),
    pedigree.partnerships.map(p => [p.id, p.individual1, p.individual2, p.twins ?? null]),
    pedigree.parentOf,
  ]);
}

/** Structures kept, most recently used last: undo and redo move between two. */
const MAX_KEPT = 4;
const byObject = new WeakMap<Pedigree, { auto?: KinshipCoefficients; x?: KinshipCoefficients }>();
const byKey = new Map<string, { auto?: KinshipCoefficients; x?: KinshipCoefficients }>();

/** How often the coefficients were reused or computed, for tests. */
export const kinshipCacheStats = { hits: 0, misses: 0 };

function kept(pedigree: Pedigree): { auto?: KinshipCoefficients; x?: KinshipCoefficients } {
  let entry = byObject.get(pedigree);
  if (entry) return entry;
  const key = kinshipKey(pedigree);
  entry = byKey.get(key);
  if (entry) byKey.delete(key);
  else {
    entry = {};
    if (byKey.size >= MAX_KEPT) byKey.delete(byKey.keys().next().value!);
  }
  byKey.set(key, entry);
  byObject.set(pedigree, entry);
  return entry;
}

/**
 * The pedigree's kinship coefficients, computed once per structure. Every
 * edit makes a new pedigree object (immer), and most edits (marking someone
 * affected, a name, a drop) leave the structure as it was, so the matrices
 * are kept under `kinshipKey` and the canvas, legend and edit panel share
 * them until the structure changes.
 */
export function kinshipOf(pedigree: Pedigree): KinshipCoefficients {
  const entry = kept(pedigree);
  if (entry.auto) kinshipCacheStats.hits++;
  else { kinshipCacheStats.misses++; entry.auto = kinshipCoefficients(pedigree); }
  return entry.auto;
}

/** The X-linked coefficients, cached like `kinshipOf`. */
export function kinshipXOf(pedigree: Pedigree): KinshipCoefficients {
  const entry = kept(pedigree);
  entry.x ??= kinshipCoefficients(pedigree, { chromosome: "X" });
  return entry.x;
}

/** Below this a float difference is rounding, not a different coefficient. */
const EPS = 1e-9;

/** Largest denominator still written as a fraction; beyond it only the decimal is readable. */
const MAX_DENOMINATOR = 256;
/** Significant figures of the decimal beside it. */
const DECIMAL_DIGITS = 4;
/** On the figure: the largest denominator written as a fraction, and the significant figures of a decimal. */
const BRIEF_MAX_DENOMINATOR = 64, BRIEF_DIGITS = 2;

/**
 * A kinship or inbreeding coefficient as text. Coefficients are sums of
 * powers of 1/2, so simple ones are exact fractions: "1/16 (0.0625)". One
 * that needs a denominator over 256 is given as a decimal alone.
 */
export function formatCoefficient(x: number): string {
  if (!(x > EPS)) return "0";
  const decimal = String(Number(x.toPrecision(DECIMAL_DIGITS)));
  const fraction = asFraction(x, MAX_DENOMINATOR);
  return fraction ? (fraction.includes("/") ? `${fraction} (${decimal})` : fraction) : decimal;
}

/**
 * A coefficient short enough to draw on the figure: a fraction up to
 * /64 ("3/8"), else two significant figures ("0.30"), which is as much as a
 * reader of a chart needs. The panels give it in full.
 */
export function briefCoefficient(x: number): string {
  if (!(x > EPS)) return "0";
  return asFraction(x, BRIEF_MAX_DENOMINATOR) ?? x.toPrecision(BRIEF_DIGITS);
}

/** True when the pedigree draws its coefficients ("Show kinship and inbreeding coefficients" in Settings). */
export function showsCoefficients(pedigree: Pedigree): boolean {
  return pedigree.canvasSettings?.showCoefficients === true;
}

/**
 * "F = 1/16", the line under the symbol of someone whose parents are
 * related, or undefined when the pedigree does not draw coefficients or the
 * person is not inbred. `pedigree` may be the drawn one: the number is that
 * of the whole pedigree, which a view filter does not change.
 */
export function inbreedingLabel(pedigree: Pedigree, individualId: string): string | undefined {
  if (!showsCoefficients(pedigree)) return undefined;
  const f = kinshipOf(wholePedigree(pedigree)).inbreeding(individualId);
  return f > EPS ? `F = ${briefCoefficient(f)}` : undefined;
}

/** "φ = 1/16" for a couple who are related, as `inbreedingLabel`. Their children's F is the same number. */
export function kinshipLabel(pedigree: Pedigree, id1: string, id2: string): string | undefined {
  if (!showsCoefficients(pedigree)) return undefined;
  const k = kinshipOf(wholePedigree(pedigree)).kinship(id1, id2);
  return k > EPS ? `φ = ${briefCoefficient(k)}` : undefined;
}

/** "3/8" (or "1"), when `x` is a whole number of 1/2^k for a denominator up to `maxDen`. */
function asFraction(x: number, maxDen: number): string | null {
  for (let den = 1; den <= maxDen; den *= 2) {
    const num = x * den;
    if (Math.abs(num - Math.round(num)) < EPS) return den === 1 ? String(Math.round(num)) : `${Math.round(num)}/${den}`;
  }
  return null;
}

/**
 * The degree of relationship a kinship coefficient corresponds to: 1/4 is
 * first degree (parent and child, full siblings), 1/8 second, 1/16 third
 * (first cousins), halving each time. "Equivalent to" because a compound
 * relationship can land on the same number, as double first cousins do on
 * 1/8. A coefficient between two degrees says so. Null when unrelated.
 */
export function degreeOfRelationship(kinship: number): string | null {
  if (!(kinship > EPS)) return null;
  const degree = -Math.log2(kinship) - 1;
  if (degree < EPS) return "genetically identical";
  const nearest = Math.round(degree);
  if (Math.abs(degree - nearest) < 1e-6) return `equivalent to ${ordinal(nearest)}-degree relatives`;
  const lower = Math.floor(degree);
  if (lower === 0) return "closer than 1st-degree relatives";
  return `between ${ordinal(lower)}- and ${ordinal(lower + 1)}-degree relatives`;
}

export interface CoupleRelatedness {
  partnershipId: string;
  partnerId: string;
  /** Kinship of the two partners, which is the inbreeding coefficient of their children. */
  kinship: number;
  /** X-linked kinship of the partners: their daughters' X-linked F. NaN when it depends on an unknown sex. */
  kinshipX: number;
}

export interface IndividualRelatedness {
  /** Inbreeding coefficient F of the individual. */
  inbreeding: number;
  /** X-linked F. NaN for a male, who has one X, and for unknown sex. */
  inbreedingX: number;
  /** One entry per couple of the individual, in pedigree order; a donor pair is not a couple and has no line to make double. */
  couples: CoupleRelatedness[];
}

/** What the edit panel says about one person. */
export function relatednessOf(
  pedigree: Pedigree,
  individualId: string,
  coefficients: KinshipCoefficients = kinshipOf(pedigree),
  xCoefficients: KinshipCoefficients = kinshipXOf(pedigree),
): IndividualRelatedness {
  return {
    inbreeding: coefficients.inbreeding(individualId),
    inbreedingX: xCoefficients.inbreeding(individualId),
    couples: couplesOf(pedigree, individualId, { donorPairs: false })
      .map(p => {
        const partnerId = partnerIn(p, individualId);
        return {
          partnershipId: p.id,
          partnerId,
          kinship: coefficients.kinship(individualId, partnerId),
          kinshipX: xCoefficients.kinship(individualId, partnerId),
        };
      }),
  };
}
