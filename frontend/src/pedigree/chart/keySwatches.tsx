import type { Pedigree, Tag, LifeStatus, Sex } from "@pedigree-editor/layout-engine";
import type { Zygosity, ChildlessStatus, Adoption, ReproductiveRole } from "@pedigree-editor/layout-engine";
import { conditionSection, conditionPaint, conditionCarrierPaint, sectorPath, tagCanvasText, PLAIN_CARRIER_TAG, PLAIN_CARRIER_ANGLES, ANNOTATION_DOT_RADIUS, TAG_TEXT_FONT_SIZE, LEGEND_SWATCH } from "../tags";
import { SymbolShape, standaloneGlyph, ProbandArrow, FamilyHistoryMark, DocumentedMark, RegionFill } from "./symbols";
import { OUTLINE_INSET } from "../constants";
import { ARROWHEAD_SIZE } from "../proband";
import { DUPLICATE_ARC_DASH } from "./DuplicateArc";
import { PLAIN_CARRIER_PAINT } from "../tagFills";
import { lifeStatusCaption, carrierDot } from "../lifeStatus";
import { type ArrowKind } from "../proband";
import { ADOPTION_DASH } from "../adoption";
import { endedMarkSegments } from "../ended";
import { CHILDLESS_DROP, CHILDLESS_BAR, CHILDLESS_BAR_GAP } from "../childless";
import { TWIN_PROVEN_BASELINE_DROP, TWIN_PROVEN_FONT_SIZE, TWIN_QUESTION_FONT_SIZE } from "../twins";
import { segmentsPathD } from "../sibshipPath";
import type { KeyRow } from "../keyRows";
import { LINE_WIDTH, DECEASED_OVERHANG } from "../constants";

/**
 * The swatches of the chart's key, one `<svg>` each with its own size and
 * viewBox: the legend on the Pedigree tab shows them as they are, and the
 * export key (`exportKey.tsx`) scales them into its rows. Symbols are drawn
 * by the canvas's own components.
 */

/** Size (px) of the symbols in the legend's swatches. */
export const LEGEND_SYMBOL_SIZE = 24;
/** Width (px) of the legend's swatch column, which the widest swatches (couple lines) fill. */
export const LEGEND_ICON_WIDTH = 48;
const SZ = LEGEND_SYMBOL_SIZE;
/** Room (px) round the symbol in an ordinary swatch. */
const SWATCH_MARGIN = 2;
/** Side (px) of an ordinary swatch: the symbol and its margin. */
const SWATCH = SZ + 2 * SWATCH_MARGIN;
/** Room (px) round the symbol where a mark reaches outside it: the deceased slash, a loss's caption. */
const WIDE_MARGIN = 6;
const WIDE_SWATCH = SZ + 2 * WIDE_MARGIN;
/** Height (px) of a swatch that is a line alone. */
const LINE_SWATCH_HEIGHT = 20;
/** The middle of a line swatch: where its couple line runs, and where marks hang from it. */
const LINE_X = LEGEND_ICON_WIDTH / 2, LINE_Y = LINE_SWATCH_HEIGHT / 2;
/** Each line of the consanguineous swatch is this far (px) from the middle. */
const DOUBLE_LINE_OFFSET = 3;
/** Width (px) of a text tag's swatch. */
const TEXT_SWATCH_WIDTH = 40;
/** Outline width (px) of a tag's square swatch. */
const TAG_SWATCH_STROKE = 1.5;
/** Font size (px) of a mark that is its own swatch: "+/-", "E", "F". */
const MARK_FONT_SIZE = 12;
/** Font size (px) of the AMAB / AFAB / UAAB swatch. */
const CODE_FONT_SIZE = 10;
/** Font size (px) of the "n" in the collapsed branch swatch. */
const BRANCH_N_FONT_SIZE = 11;

/** An ordinary swatch: the symbol's box from (0, 0), with `SWATCH_MARGIN` round it. */
function SymbolSwatch({ children }: { children: React.ReactNode }) {
  return <svg width={SWATCH} height={SWATCH} viewBox={`${-SWATCH_MARGIN} ${-SWATCH_MARGIN} ${SWATCH} ${SWATCH}`}>{children}</svg>;
}

/** A swatch with no symbol box (text, a dot, lines), drawn from its top left corner. */
function PlainSwatch({ width = SWATCH, height = SWATCH, children }: { width?: number; height?: number; children: React.ReactNode }) {
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>{children}</svg>;
}

/** A swatch of lines alone, as wide as the swatch column. */
function LineSwatch({ height = LINE_SWATCH_HEIGHT, children }: { height?: number; children: React.ReactNode }) {
  return <PlainSwatch width={LEGEND_ICON_WIDTH} height={height}>{children}</PlainSwatch>;
}

/**
 * The outline of a plain sex symbol in the box from (0, 0) to (SZ, SZ), inset
 * by half its stroke as on the chart.
 */
function Outline({ sex, fill }: { sex: Sex; fill: string }) {
  const c = SZ / 2, i = OUTLINE_INSET;
  return (
    <>
      {sex === "male" && (
        <rect x={i} y={i} width={SZ - 2 * i} height={SZ - 2 * i} stroke="black" strokeWidth={LINE_WIDTH} fill={fill} />
      )}
      {sex === "female" && (
        <circle cx={c} cy={c} r={c - i} stroke="black" strokeWidth={LINE_WIDTH} fill={fill} />
      )}
      {sex === "unknown" && (
        <polygon
          points={`${c},${i} ${SZ - i},${c} ${c},${SZ - i} ${i},${c}`}
          stroke="black" strokeWidth={LINE_WIDTH} fill={fill}
        />
      )}
    </>
  );
}

// ── Inline SVG symbol renderers ────────────────────────────────────────────────

function SymbolSvg({ sex, affected = false, carrier = false }: { sex: Sex; affected?: boolean; carrier?: boolean }) {
  const fill = affected ? "black" : "white";
  return (
    <SymbolSwatch>
      <Outline sex={sex} fill={fill} />
      {carrier && !affected && (
        <circle {...carrierDot(undefined, SZ)} fill="black" />
      )}
    </SymbolSwatch>
  );
}

function DeceasedSvg({ sex }: { sex: Sex }) {
  return (
    <svg width={WIDE_SWATCH} height={WIDE_SWATCH} viewBox={`${-WIDE_MARGIN} ${-WIDE_MARGIN} ${WIDE_SWATCH} ${WIDE_SWATCH}`}>
      <Outline sex={sex} fill="white" />
      <line x1={-DECEASED_OVERHANG} y1={-DECEASED_OVERHANG} x2={SZ + DECEASED_OVERHANG} y2={SZ + DECEASED_OVERHANG} stroke="black" strokeWidth={LINE_WIDTH} />
    </svg>
  );
}

/** Symbol with the "?" above it: family history not known. */
function FamilyHistorySvg({ sex }: { sex: Sex }) {
  return (
    <svg width="36" height="36" viewBox="-6 -14 36 42">
      <SymbolShape glyph={standaloneGlyph({ id: "legend", sex, affected: false, sibOrder: 0 })} size={SZ} />
      <FamilyHistoryMark size={SZ} hasParents={false} />
    </svg>
  );
}

/** Carrier with no condition recorded in NSGC 2022: the canvas's own dotted right half. */
function PlainCarrierSvg({ sex }: { sex: Sex }) {
  const [start, end] = PLAIN_CARRIER_ANGLES;
  return (
    <SymbolSwatch>
      <SymbolShape glyph={{ ...standaloneGlyph({ id: "legend", sex, affected: false, sibOrder: 0 }), paint: { sectors: [{ tag: PLAIN_CARRIER_TAG, start, end, ...PLAIN_CARRIER_PAINT, carrier: true }], base: "white", core: false, dot: false } }} size={SZ} clipId={`legend-plain-carrier-${sex}`} />
    </SymbolSwatch>
  );
}

/** Presymptomatic carrier: the canvas's own symbol with its vertical line. */
function PresymptomaticSvg({ sex }: { sex: Sex }) {
  return (
    <SymbolSwatch>
      <SymbolShape glyph={standaloneGlyph({ id: "legend", sex, affected: false, presymptomatic: true, sibOrder: 0 })} size={SZ} />
    </SymbolSwatch>
  );
}

/** "+/-" (2022) or "E" (2008) for the result marks row. */
function EvaluationSvg({ mark }: { mark: string }) {
  return (
    <PlainSwatch>
      <text x={SWATCH / 2} y={SWATCH / 2 + MARK_FONT_SIZE / 3} textAnchor="middle" fontFamily="sans-serif" fontSize={MARK_FONT_SIZE} fill="black">{mark}</text>
    </PlainSwatch>
  );
}

/** Symbol with the "*" at its lower right: documented evaluation. */
function DocumentedSvg({ sex }: { sex: Sex }) {
  const s = 18;
  return (
    <svg width="28" height="28" viewBox="-2 -2 30 30">
      <SymbolShape glyph={standaloneGlyph({ id: "legend", sex, affected: false, sibOrder: 0 })} size={s} />
      <DocumentedMark size={s} adopted={false} />
    </svg>
  );
}

/** Proband arrow with its "P", or the consultand's without, drawn by the canvas's own ProbandArrow. */
function ProbandSvg({ sex, kind }: { sex: Sex; kind: ArrowKind }) {
  return (
    <svg width="46" height="46" viewBox="-30 -2 56 56">
      <defs>
        <marker id="legend-arrowhead" markerWidth={ARROWHEAD_SIZE} markerHeight={ARROWHEAD_SIZE} refX={ARROWHEAD_SIZE} refY={ARROWHEAD_SIZE / 2} orient="auto">
          <polygon points={`0 0, ${ARROWHEAD_SIZE} ${ARROWHEAD_SIZE / 2}, 0 ${ARROWHEAD_SIZE}`} fill="black" />
        </marker>
      </defs>
      <Outline sex={sex} fill="white" />
      <ProbandArrow size={SZ} kind={kind} markerId="legend-arrowhead" />
    </svg>
  );
}

/**
 * How a tag looks on a symbol: its section of a square, a dot, or coloured
 * text. `carrier`: the condition's carrier fill.
 */
export function TagSwatchSvg({ tag, pedigree, carrier = false }: { tag: Tag; pedigree: Pedigree; carrier?: boolean }) {
  // The square at the size the export key draws it, in the middle of an ordinary swatch.
  const s = LEGEND_SWATCH, x = (SWATCH - s) / 2, y = x, cx = x + s / 2, cy = y + s / 2;
  const paint = carrier ? conditionCarrierPaint(tag, pedigree) : conditionPaint(tag, pedigree);
  if (tag.style === "quadrant") {
    const [start, end] = conditionSection(tag, pedigree).angles;
    const clipId = `legend-clip-${tag.id}${carrier ? "-carrier" : ""}`;
    return (
      <PlainSwatch>
        <clipPath id={clipId}><rect x={x} y={y} width={s} height={s} /></clipPath>
        <rect x={x} y={y} width={s} height={s} fill="white" stroke="black" strokeWidth={TAG_SWATCH_STROKE} />
        <g clipPath={`url(#${clipId})`}>
          <RegionFill fill={paint.fill} color={paint.color} d={sectorPath(cx, cy, s, start, end)} box={{ x, y, size: s }} clipId={`${clipId}-fill`} />
        </g>
        <rect x={x} y={y} width={s} height={s} fill="none" stroke="black" strokeWidth={TAG_SWATCH_STROKE} />
      </PlainSwatch>
    );
  }
  if (tag.style === "dot") {
    return (
      <PlainSwatch>
        <circle cx={SWATCH / 2} cy={SWATCH / 2} r={ANNOTATION_DOT_RADIUS} fill={paint.color} />
      </PlainSwatch>
    );
  }
  return (
    <PlainSwatch width={TEXT_SWATCH_WIDTH}>
      <text x={TEXT_SWATCH_WIDTH / 2} y={SWATCH / 2 + TAG_TEXT_FONT_SIZE / 2 - 1} textAnchor="middle" fontFamily="sans-serif" fontSize={TAG_TEXT_FONT_SIZE} fill={paint.color}>
        {tagCanvasText(tag)}
      </text>
    </PlainSwatch>
  );
}

/** A tagged affected person: light grey standing for any tag colours, round the black centre. */
function AffectedCoreSvg({ sex }: { sex: Sex }) {
  const sample: Tag = { id: "legend-sample", label: "", color: "#bdbdbd", style: "quadrant" };
  return (
    <SymbolSwatch>
      <SymbolShape glyph={{ ...standaloneGlyph({ id: "", sex, affected: true, sibOrder: 0 }), paint: { sectors: [{ tag: sample, start: 0, end: 360, color: sample.color, fill: "solid" }], base: "white", core: true, dot: false } }} size={SZ} clipId="legend-affected-core" />
    </SymbolSwatch>
  );
}

/** Adoption brackets reuse the canvas renderer; wider so the brackets fit. */
function AdoptedSvg({ sex, adopted }: { sex: Sex; adopted: Adoption }) {
  return (
    <svg width="36" height="28" viewBox="-8 -4 36 28">
      <SymbolShape glyph={standaloneGlyph({ id: "", sex, affected: false, sibOrder: 0, adopted })} size={SZ} clipId={`legend-adopted-${adopted}`} />
    </svg>
  );
}

/** "D" or "S" inside the symbol, from the canvas renderer. */
function RoleSvg({ sex, role }: { sex: Sex; role: ReproductiveRole }) {
  return (
    <SymbolSwatch>
      <SymbolShape glyph={standaloneGlyph({ id: "", sex, affected: false, sibOrder: 0, reproductiveRole: role })} size={SZ} clipId={`legend-role-${role}`} />
    </SymbolSwatch>
  );
}

/** An unaffected symbol with the "?" inside: affected status not known. */
function AffectedUnknownSvg({ sex }: { sex: Sex }) {
  return (
    <SymbolSwatch>
      <SymbolShape glyph={{ ...standaloneGlyph({ id: "", sex, affected: false, sibOrder: 0 }), letter: "?" }} size={SZ} clipId="legend-affected-unknown" />
    </SymbolSwatch>
  );
}

/** A slanting line of assisted reproduction, dashed for a social parent. */
function AssistedLineSvg({ dashed }: { dashed: boolean }) {
  return (
    <LineSwatch>
      <line x1={14} y1={2} x2={34} y2={18} stroke="black" strokeWidth={LINE_WIDTH} strokeDasharray={dashed ? ADOPTION_DASH : undefined} />
    </LineSwatch>
  );
}

/** A collapsed branch: a diamond with "n" in it. */
function CollapsedBranchSvg() {
  const c = SZ / 2;
  return (
    <SymbolSwatch>
      <Outline sex="unknown" fill="white" />
      <text x={c} y={c + 4} textAnchor="middle" fontFamily="sans-serif" fontSize={BRANCH_N_FONT_SIZE} fontStyle="italic">n</text>
    </SymbolSwatch>
  );
}

/** Pregnancy / loss symbols reuse the canvas renderer so the legend matches exactly. */
function LifeStatusSvg({ sex, lifeStatus }: { sex: Sex; lifeStatus: LifeStatus }) {
  // Extra room below for the "SB" / "ECT" caption and the stillbirth slash overhang.
  const h = WIDE_SWATCH + (lifeStatusCaption(lifeStatus) ? 6 : 4);
  return (
    <svg width={WIDE_SWATCH} height={h} viewBox={`${-WIDE_MARGIN} ${-WIDE_MARGIN} ${WIDE_SWATCH} ${h}`}>
      <SymbolShape glyph={standaloneGlyph({ id: "", sex, affected: false, sibOrder: 0, lifeStatus })} size={SZ} clipId={`legend-life-${lifeStatus}`} />
    </svg>
  );
}

function CoupleSvg() {
  return (
    <LineSwatch>
      <line x1={0} y1={LINE_Y} x2={LEGEND_ICON_WIDTH} y2={LINE_Y} stroke="black" strokeWidth={LINE_WIDTH} />
    </LineSwatch>
  );
}

/** Couple line with the childless mark under it. */
function ChildlessSvg({ status }: { status: ChildlessStatus }) {
  // The mark at its size on the chart, hung from a couple line near the top of the swatch.
  const top = 4, bar = top + CHILDLESS_DROP;
  const left = LINE_X - CHILDLESS_BAR / 2, right = LINE_X + CHILDLESS_BAR / 2;
  return (
    <LineSwatch height={SWATCH}>
      <line x1={0} y1={top} x2={LEGEND_ICON_WIDTH} y2={top} stroke="black" strokeWidth={LINE_WIDTH} />
      <line x1={LINE_X} y1={top} x2={LINE_X} y2={bar} stroke="black" strokeWidth={LINE_WIDTH} />
      <line x1={left} y1={bar} x2={right} y2={bar} stroke="black" strokeWidth={LINE_WIDTH} />
      {status === "infertility" && <line x1={left} y1={bar - CHILDLESS_BAR_GAP} x2={right} y2={bar - CHILDLESS_BAR_GAP} stroke="black" strokeWidth={LINE_WIDTH} />}
    </LineSwatch>
  );
}

/** Twin fork: two drops from one point on the bar, a bar across for MZ, "?" for unknown, "*" when proven. */
function TwinsSvg({ zygosity, proven }: { zygosity: Zygosity; proven?: boolean }) {
  return (
    <LineSwatch height={SWATCH}>
      <line x1={8} y1={3} x2={40} y2={3} stroke="black" strokeWidth={LINE_WIDTH} />
      <line x1={24} y1={3} x2={12} y2={27} stroke="black" strokeWidth={LINE_WIDTH} />
      <line x1={24} y1={3} x2={36} y2={27} stroke="black" strokeWidth={LINE_WIDTH} />
      {zygosity === "monozygotic" && <line x1={18} y1={15} x2={30} y2={15} stroke="black" strokeWidth={LINE_WIDTH} />}
      {zygosity === "unknown" && <text x={24} y={19} textAnchor="middle" fontFamily="sans-serif" fontSize={TWIN_QUESTION_FONT_SIZE} fontWeight="bold">?</text>}
      {proven && <text x={24} y={(zygosity === "monozygotic" ? 21 : 15) + TWIN_PROVEN_BASELINE_DROP} textAnchor="middle" fontFamily="sans-serif" fontSize={TWIN_PROVEN_FONT_SIZE} fontWeight="bold">*</text>}
    </LineSwatch>
  );
}

/** Couple line with the ended relationship break. */
/** The dashed arc joining two copies of someone drawn more than once. */
function DuplicateArcSvg() {
  return (
    <LineSwatch>
      <path d="M 4 17 Q 24 -5 44 17" stroke="black" strokeWidth={LINE_WIDTH} strokeDasharray={DUPLICATE_ARC_DASH} fill="none" />
    </LineSwatch>
  );
}

function EndedSvg() {
  return (
    <LineSwatch>
      <line x1={0} y1={LINE_Y} x2={LEGEND_ICON_WIDTH} y2={LINE_Y} stroke="black" strokeWidth={LINE_WIDTH} />
      <path d={segmentsPathD(endedMarkSegments(LINE_X, LINE_Y))} stroke="black" strokeWidth={LINE_WIDTH} fill="none" />
    </LineSwatch>
  );
}

function ConsanguineousSvg() {
  return (
    <LineSwatch>
      <line x1={0} y1={LINE_Y - DOUBLE_LINE_OFFSET} x2={LEGEND_ICON_WIDTH} y2={LINE_Y - DOUBLE_LINE_OFFSET} stroke="black" strokeWidth={LINE_WIDTH} />
      <line x1={0} y1={LINE_Y + DOUBLE_LINE_OFFSET} x2={LEGEND_ICON_WIDTH} y2={LINE_Y + DOUBLE_LINE_OFFSET} stroke="black" strokeWidth={LINE_WIDTH} />
    </LineSwatch>
  );
}

/** The AMAB / AFAB / UAAB code written under a symbol drawn by gender identity. */
function CodeSvg({ code }: { code: string }) {
  return (
    <PlainSwatch>
      <text x={SWATCH / 2} y={SWATCH / 2 + 3} textAnchor="middle" fontFamily="sans-serif" fontSize={CODE_FONT_SIZE} fill="black">{code}</text>
    </PlainSwatch>
  );
}

/** A row with a swatch in the Symbols or Relationships section: every kind but a tag and a clinical detail. */
export type SwatchRow = Exclude<KeyRow, { kind: "tag" | "clinicalDetail" | "agesAsOf" | "relativesLeftOut" }>;

/**
 * The swatch of one row. One case for each kind of row in `keyRows`: a new
 * kind does not compile until it is drawn here (and in the export key).
 */
export function KeySwatch({ row }: { row: SwatchRow }): React.ReactNode {
  switch (row.kind) {
    case "sex": return <SymbolSvg sex={row.shape} />;
    case "assignedAtBirth":
    case "vsc": return <CodeSvg code={row.code} />;
    case "affected": return <SymbolSvg sex={row.shape} affected />;
    case "affectedCore": return <AffectedCoreSvg sex={row.shape} />;
    case "carrier": return row.half ? <PlainCarrierSvg sex={row.shape} /> : <SymbolSvg sex={row.shape} carrier />;
    case "presymptomatic": return <PresymptomaticSvg sex={row.shape} />;
    case "deceased": return <DeceasedSvg sex={row.shape} />;
    case "proband":
    case "consultand": return <ProbandSvg sex={row.shape} kind={row.kind} />;
    case "familyHistoryUnknown": return <FamilyHistorySvg sex={row.shape} />;
    case "evaluation": return <EvaluationSvg mark={row.mark} />;
    case "inbreeding": return <EvaluationSvg mark="F" />;
    case "kinship": return <EvaluationSvg mark="φ" />;
    case "documented": return <DocumentedSvg sex={row.shape} />;
    case "lifeStatus": return <LifeStatusSvg sex={row.shape} lifeStatus={row.status} />;
    case "adopted": return <AdoptedSvg sex={row.shape} adopted={row.adopted} />;
    case "affectedUnknown": return <AffectedUnknownSvg sex={row.shape} />;
    case "role": return <RoleSvg sex={row.shape} role={row.role} />;
    case "group":
    case "collapsedBranch": return <CollapsedBranchSvg />;
    case "couple": return <CoupleSvg />;
    case "consanguineous": return <ConsanguineousSvg />;
    case "ended": return <EndedSvg />;
    case "childless": return <ChildlessSvg status={row.status} />;
    case "twins": return <TwinsSvg zygosity={row.zygosity} proven={row.proven} />;
    case "assistedLine": return <AssistedLineSvg dashed={row.line === "social"} />;
    case "duplicate": return <DuplicateArcSvg />;
    default: {
      const unhandled: never = row;
      return unhandled;
    }
  }
}
