import type { ClinicalDetailField } from "../../pedigree/clinicalDetails";

/** Padding (px) around a figure when `SvgExportOptions.padding` is not given. */
export const DEFAULT_PADDING = 40;

export interface SvgExportOptions {
  /**
   * Replace names/DOB/age/notes with NSGC generation-individual notation
   * (I-1, I-2, II-1 …) before rendering. The data model is NOT mutated.
   */
  deidentify?: boolean;

  /**
   * The pedigree was de-identified before it got here (the editor's image
   * link carries `deidentify(pedigree)`): draw it as a de-identified export
   * looks, names in regular weight, without removing anything more.
   */
  deidentified?: boolean;

  /**
   * When deidentify=true: instead of omitting ages entirely, bucket the
   * computed age into a clinical range (infant / child / teen / 20s / 30s …).
   * Has no effect when deidentify=false.
   */
  ageBuckets?: boolean;

  /**
   * When deidentify=true: which free text the de-identified copy keeps.
   * Missing keys take `DEIDENTIFY_KEEP_DEFAULTS`. Names, dates, the
   * free-text age and the chart title always go.
   */
  deidentifyKeep?: Partial<DeidentifyKeep>;

  /**
   * When deidentify=true: the clinical details (referral reason, ancestry,
   * historian, recorder, date) the de-identified key keeps. Default: none.
   */
  deidentifyKeepClinical?: readonly ClinicalDetailField[];

  /** Padding (px) added on all four sides. Default: DEFAULT_PADDING. */
  padding?: number;

  /**
   * Optional title line rendered above the pedigree. Default: none. Callers
   * pass `chartTitle(pedigree, name)` from `pedigree/labels.ts`.
   */
  title?: string;

  /**
   * Compact layout: 70% row height and 85% slot width, matching the canvas
   * compact mode. Standard top-down layout only. Default: false.
   */
  compact?: boolean;

  /**
   * Draw the key, at `keyPosition`. Default: true. The guide pages' figures
   * (`src/guides/`) leave it out, as their text says what each symbol is,
   * and so does the editor's U-shape view, whose legend is on the Pedigree tab.
   */
  key?: boolean;

  /**
   * Where the key goes (#241, #284). Left out, the position that makes the
   * figure grow least (`chooseKeyPlace` in `keyPlacement.ts`). Either way the
   * key goes into the chart's free space when there is room.
   */
  keyPosition?: KeyPosition;

  /** Render as U-shape (horseshoe) layout instead of standard top-down. */
  uShape?: boolean;

  /**
   * U-shape only: draw married-in partners beside their blood partner.
   * Default: true. When false only blood descendants of the founders are drawn.
   */
  uShapePartners?: boolean;

  /** Show the parametric spine as a red dashed overlay (development aid). */
  debugSpine?: boolean;

  /**
   * U-shape only: write each person's id on their group (`data-id`, and
   * `data-dup-of` on a second copy), so the editor's U-shape view can tell
   * who was clicked. Default: false. Exported files never carry ids: a PED
   * import makes the file's individual IDs the ids, and they can be names.
   */
  personIds?: boolean;
}

/** The free text a de-identified export can keep or drop. */
export interface DeidentifyKeep {
  /** Evaluation detail text, "BRCA1 c.5266dupC" in "BRCA1 c.5266dupC +". */
  evaluationDetail: boolean;
  /**
   * With the detail dropped: keep each evaluation's result mark ("+", "E1-")
   * and the documented "*". False drops the evaluations entirely. Ignored
   * while `evaluationDetail` is true.
   */
  evaluationMarks: boolean;
  /** Ages of onset under the symbol (`onset` and `tagOnset`). */
  onset: boolean;
  /** Text above a double line: `consanguinityLabel` and the named relationship. */
  consanguinityLabels: boolean;
  /** Text-style tags, such as a genotype, under the symbol and in the key. */
  textTags: boolean;
  /** Karyotypes under the symbol ("47,XY,+21"). */
  karyotypes: boolean;
  /** The reason under a childless or infertility mark (`Partnership.childlessReason`). */
  childlessReason: boolean;
  /**
   * People's notes, drawn as the canvas draws them (`showNotes`,
   * `notesLength`). The free text most likely to hold a name or a date.
   */
  notes: boolean;
}

/**
 * The maintainer's defaults on #111: drop evaluation detail and onset, keep
 * the rest. The childless reason is clinical free text like them, so it is
 * dropped too (#225). Notes are dropped unless chosen (#242).
 */
export const DEIDENTIFY_KEEP_DEFAULTS: DeidentifyKeep = {
  evaluationDetail: false,
  evaluationMarks: true,
  onset: false,
  consanguinityLabels: true,
  textTags: true,
  karyotypes: true,
  childlessReason: false,
  notes: false,
};

/** Where the key goes in an exported figure (#241, #284): a corner, or the middle of an edge. */
export type KeyPosition = "top-left" | "top" | "top-right" | "left" | "right" | "bottom-left" | "bottom" | "bottom-right";
