/**
 * Gender identity on the symbol (NSGC 2022, Bennett et al., J Genet
 * Couns 31:1238). `Individual.sex` is biological sex and is what the layout,
 * kinship, PED export and twins use; nothing here changes that. This module
 * only decides which symbol shape is drawn and what is written under it.
 *
 * With `canvasSettings.symbolsShow` "gender" (the default), a person with a
 * recorded gender identity is drawn with that gender's symbol (square for a
 * man, circle for a woman, diamond for non-binary) and, unless the gender
 * matches their sex, the sex assigned at birth is written under the symbol:
 * AMAB, AFAB or UAAB (unknown). Everyone else is drawn by sex. Pregnancies
 * and losses have no gender identity. "sex" draws biological sex throughout.
 *
 * Framework-free and shared by the canvas, the legend, both SVG
 * exporters and the lints.
 */

import type { GenderIdentity, Individual, Pedigree, Sex, SymbolsShowMode } from "@pedigree-editor/layout-engine";

export const GENDER_IDENTITY_OPTIONS: { value: GenderIdentity; label: string }[] = [
  { value: "man",       label: "Man / boy" },
  { value: "woman",     label: "Woman / girl" },
  { value: "nonbinary", label: "Non-binary / gender diverse" },
];

const SHAPE_OF_GENDER: Record<GenderIdentity, Sex> = { man: "male", woman: "female", nonbinary: "unknown" };

const ASSIGNED_AT_BIRTH: Record<Sex, string> = { male: "AMAB", female: "AFAB", unknown: "UAAB" };

/** The codes in the order they are written and listed. */
const CODE_ORDER = ["AMAB", "AFAB", "UAAB"];

/** The pedigree's symbol setting; anything absent or unrecognised is "gender". */
export function symbolsShowMode(pedigree: Pick<Pedigree, "canvasSettings">): SymbolsShowMode {
  return pedigree?.canvasSettings?.symbolsShow === "sex" ? "sex" : "gender";
}

/** The gender identity that counts for drawing: none for a pregnancy or loss, or an unknown value. */
export function genderIdentityOf(ind: Pick<Individual, "genderIdentity" | "lifeStatus">): GenderIdentity | undefined {
  if (ind.lifeStatus) return undefined;
  const g = ind.genderIdentity;
  return g && g in SHAPE_OF_GENDER ? g : undefined;
}

/** True when the symbol is drawn from the gender identity rather than the sex. */
export function drawsGender(ind: Pick<Individual, "genderIdentity" | "lifeStatus">, pedigree: Pick<Pedigree, "canvasSettings">): boolean {
  return symbolsShowMode(pedigree) === "gender" && genderIdentityOf(ind) !== undefined;
}

/** The shape to draw: square for "male", circle for "female", diamond for "unknown". */
export function symbolSex(ind: Pick<Individual, "sex" | "genderIdentity" | "lifeStatus">, pedigree: Pick<Pedigree, "canvasSettings">): Sex {
  const g = genderIdentityOf(ind);
  return g && symbolsShowMode(pedigree) === "gender" ? SHAPE_OF_GENDER[g] : ind.sex;
}

/**
 * The sex assigned at birth written under a symbol drawn by gender ("AMAB",
 * "AFAB", "UAAB"), or undefined when nothing is written: gender not drawn,
 * or a man who is male or a woman who is female. A non-binary person always
 * gets one, since the diamond alone does not say their sex.
 */
export function assignedAtBirthText(ind: Pick<Individual, "sex" | "genderIdentity" | "lifeStatus">, pedigree: Pick<Pedigree, "canvasSettings">): string | undefined {
  if (!drawsGender(ind, pedigree)) return undefined;
  const g = genderIdentityOf(ind)!;
  if (g !== "nonbinary" && SHAPE_OF_GENDER[g] === ind.sex) return undefined;
  return ASSIGNED_AT_BIRTH[ind.sex];
}

/** Legend wording for each code. */
const ASSIGNED_AT_BIRTH_LABEL: Record<string, string> = {
  AMAB: "Assigned male at birth",
  AFAB: "Assigned female at birth",
  UAAB: "Unassigned or unknown sex at birth",
};

/**
 * The codes written under `people` and under group symbols (`groupCodes`, as
 * `groupAssignedAtBirth` writes them, "AMAB/AFAB"), in AMAB, AFAB, UAAB
 * order, with their legend labels.
 */
export function assignedAtBirthInUse(
  people: readonly Individual[], pedigree: Pick<Pedigree, "canvasSettings">, groupCodes: readonly string[] = [],
): { code: string; label: string }[] {
  const used = new Set<string>(groupCodes.flatMap(c => c.split("/")));
  for (const ind of people) {
    const t = assignedAtBirthText(ind, pedigree);
    if (t) used.add(t);
  }
  return CODE_ORDER.filter(c => used.has(c)).map(c => ({ code: c, label: ASSIGNED_AT_BIRTH_LABEL[c]! }));
}

const GENDER_OF_SHAPE: Record<Sex, GenderIdentity> = { male: "man", female: "woman", unknown: "nonbinary" };

/**
 * How a group symbol standing for `members` is drawn (NSGC 2022: grouped
 * symbols follow gender). `sex` is theirs when they share one, else unknown.
 * The shape is the one they would all be drawn with by gender, else a
 * diamond; `genderIdentity` is set when that shape is not the sex's, so
 * `symbolSex` draws it in gender mode and the sex in "biological sex" mode.
 */
export function groupSymbolSex(members: readonly Pick<Individual, "sex" | "genderIdentity" | "lifeStatus">[]): Pick<Individual, "sex" | "genderIdentity"> {
  const sexes = new Set(members.map(i => i.sex));
  const sex: Sex = sexes.size === 1 ? members[0]!.sex : "unknown";
  const shapes = new Set(members.map(i => {
    const g = genderIdentityOf(i);
    return g ? SHAPE_OF_GENDER[g] : i.sex;
  }));
  const shape: Sex = shapes.size === 1 ? [...shapes][0]! : "unknown";
  return shape === sex ? { sex } : { sex, genderIdentity: GENDER_OF_SHAPE[shape] };
}

/**
 * The sex assigned at birth written under a group symbol: the members'
 * codes joined, "AMAB/AFAB", when every member is drawn with a code and
 * with the same symbol (a group of non-binary people, or of trans men).
 * Undefined otherwise: a diamond with no code is a group of unknown or
 * mixed sex and gender (NSGC 2022).
 */
export function groupAssignedAtBirth(members: readonly Individual[], pedigree: Pick<Pedigree, "canvasSettings">): string | undefined {
  if (members.length === 0) return undefined;
  const codes = members.map(i => assignedAtBirthText(i, pedigree));
  if (codes.some(c => !c)) return undefined;
  if (new Set(members.map(i => symbolSex(i, pedigree))).size !== 1) return undefined;
  return CODE_ORDER.filter(c => codes.includes(c)).join("/");
}

/** True when anyone in `pedigree` is drawn with their gender identity's symbol. */
export function anyDrawnByGender(pedigree: Pedigree): boolean {
  return pedigree.individuals.some(i => drawsGender(i, pedigree));
}
