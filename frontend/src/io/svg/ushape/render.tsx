/**
 * U-shape export, step 4: the figure. Symbols and the text beside them, the
 * consanguinity labels, title and key, assembled into the SVG.
 */
import { svgMarkup } from "../../../pedigree/svgMarkup";
import { type Pedigree } from "@pedigree-editor/layout-engine";
import { deidentify } from "../deidentify";
import { drawnPedigree } from "../../../pedigree/collapse";
import { exportKeyMarkup } from "../../../pedigree/exportKey";
import { DEFAULT_PADDING, type SvgExportOptions } from "../types";
import { nameCharWidth, textWidth, titleWidth } from "../../../pedigree/labels";
import { textUnder } from "../../../pedigree/labelBlock";
import type { PersonGlyph } from "../../../pedigree/personGlyph";
import { CONSANGUINITY_LABEL_FONT_SIZE } from "../../../pedigree/consanguinityLabel";
import { PersonMarks } from "../../../pedigree/chart/PersonSymbol";
import { TextUnderSymbol, ProbandMarkerDef } from "../../../pedigree/chart/symbols";
import { ChartTitle } from "../../../pedigree/chart/ChartTitle";
import { NODE_SIZE } from "../../../pedigree/constants";
import { LABEL_LINE_HEIGHT } from "../../../pedigree/labels";
import { HALF, PROBAND_TAIL, r, escapeXml } from "./constants";
import { walk } from "./tree";
import { build, nodeAt, toLayout, glyphOf, type UShapeLayout, type UShapeCoupleLabel, type Built } from "./layout";
import { trackPath, renderConnectors } from "./connectors";
import { EMPTY_FIGURE_SVG, withKey } from "../keyPlacement";

// The white backing of a consanguinity label: just the text's box, from cap
// height above the top baseline to the descenders below the bottom one.
const BACKING_CAP = 8;
const BACKING_DESCENT = 2.5;
const BACKING_SIDE_PAD = 1;
/** How near (px) a dashed link may pass a line of a person's text before the text gets a white backing. */
const LINK_TEXT_PAD = 1;
/** Past the last line of a label that the figure's bounds allow for it. */
const LABEL_REACH_MARGIN = 6;
// The chart title: the height added to the figure for it, and its baseline
// below half the padding.
const TITLE_BAND_HEIGHT = 28;
const TITLE_BASELINE = 14;

export function renderCoupleLabels(labels: UShapeCoupleLabel[]): string[] {
  return labels.map(l =>
    `<g transform="translate(${r(l.x)} ${r(l.y)}) rotate(${r(l.rotation)})">` +
    (l.backed
      // Just the text's box, so it hides nothing but the link.
      ? `<rect x="${r(-l.width / 2 - BACKING_SIDE_PAD)}" y="${r(Math.min(...l.baselines) - BACKING_CAP)}" width="${r(l.width + 2 * BACKING_SIDE_PAD)}" height="${r(Math.max(...l.baselines) - Math.min(...l.baselines) + (BACKING_CAP + BACKING_DESCENT))}" fill="white"/>`
      : "") +
    l.lines.map((line, i) =>
      `<text x="0" y="${r(l.baselines[i]!)}" text-anchor="middle" font-family="sans-serif" font-size="${CONSANGUINITY_LABEL_FONT_SIZE}" fill="black">${escapeXml(line)}</text>`).join("") +
    `</g>`);
}

/**
 * Each person as the standard figure and the canvas draw them
 * (`PersonMarks` and `TextUnderSymbol`, #139), turned along the track:
 * each person's glyph (outline, fills, slash, letters, "?", "*" and the text
 * under it) is one group turned with the track, as in the FAME figure the
 * U-shape follows (`claude/export_u_plan.md`). The one exception is the
 * proband's "P", kept upright: the proband and consultand arrows are read as
 * marks laid over the chart. The title and the key stand upright too, since
 * they are not on the track. For anyone with a sibship hanging from the
 * symbol itself (by partners who are not drawn), the line runs down through
 * the text, so it gets a white backing; so does text that a dashed link
 * between two copies of someone crosses on its way across the figure
 * (`crossLinks`), as a consanguinity label does.
 */
export function renderSymbols(pedigree: Pedigree, b: Built, layout: UShapeLayout, personIds = false): string[] {
  const links = crossLinks(layout);
  const byId = new Map(pedigree.individuals.map(i => [i.id, i]));
  const out: string[] = [];
  let seq = 0;
  walk(b.root, n => {
    const solo = n.unions.some(w => w.kind === "solo" && w.kids.length > 0);
    n.members.forEach((m, i) => {
      const ind = byId.get(m.id);
      if (!ind) return;
      const pos = nodeAt(n, i, b.geom);
      const clipId = `symbol-clip-${seq++}`;
      // What is drawn for the person, as the standard figure and the canvas have it.
      const glyph = glyphOf(ind, pedigree, b.nameWeight, n.members.length > 1);
      const backed = (solo && m.id === n.blood) || links.some(l => crossesText(l, pos, glyph));
      const id = personIds ? ` ${m.dup ? "data-dup-of" : "data-id"}="${escapeXml(m.id)}"` : "";
      out.push(
        `<g${id} transform="translate(${r(pos.x)} ${r(pos.y)}) rotate(${r(pos.rotation)})">` +
        svgMarkup(
          <g transform={`translate(${-HALF} ${-HALF})`}>
            <TextUnderSymbol
              glyph={backed ? { ...glyph, labelsBacked: true } : glyph} nameLines={glyph.figureNameLines} size={NODE_SIZE}
              fullName={glyph.name}
            />
            <PersonMarks glyph={glyph} clipId={clipId} upright={r(-pos.rotation)} />
          </g>,
        ) +
        `</g>`,
      );
    });
  });
  return out;
}

type Seg = [number, number, number, number];

/** The straight dashed links between two copies of someone on different tracks (`renderConnectors`). */
function crossLinks(layout: UShapeLayout): Seg[] {
  return layout.duplicates.flatMap(dup => {
    const orig = layout.nodes.get(dup.id);
    return orig && orig.depth !== dup.depth ? [[dup.x, dup.y, orig.x, orig.y] as Seg] : [];
  });
}

/** Does the segment run through a line of the text beside the person at `pos` (with its turn)? */
function crossesText([x1, y1, x2, y2]: Seg, pos: { x: number; y: number; rotation: number }, glyph: PersonGlyph): boolean {
  // Into the person's own frame: their centre at the origin, the text below.
  const t = -pos.rotation * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
  const local = (x: number, y: number): [number, number] => [(x - pos.x) * cos - (y - pos.y) * sin, (x - pos.x) * sin + (y - pos.y) * cos];
  const [ax, ay] = local(x1, y1), [bx, by] = local(x2, y2);
  const at = textUnder(glyph, glyph.figureNameLines);
  const lines = [
    ...glyph.figureNameLines.map((l, k) => ({ y: at.nameY[k]!, w: textWidth(l, nameCharWidth(glyph.nameWeight)) })),
    ...glyph.detailLines.map((l, k) => ({ y: at.detailY[k]!, w: textWidth(l) })),
  ];
  return lines.some(({ y, w }) => segmentMeetsBox(ax, ay, bx, by, -w / 2 - LINK_TEXT_PAD, y - BACKING_CAP - LINK_TEXT_PAD, w / 2 + LINK_TEXT_PAD, y + BACKING_DESCENT + LINK_TEXT_PAD));
}

/** Segment against an axis-aligned box (Liang-Barsky clipping). */
function segmentMeetsBox(ax: number, ay: number, bx: number, by: number, x1: number, y1: number, x2: number, y2: number): boolean {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x1], [dx, x2 - ax], [-dy, ay - y1], [dy, y2 - ay]] as const) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

export function renderDebugTracks(b: Built, layout: UShapeLayout): string[] {
  let lo = 0, hi = 0;
  for (const n of [...layout.nodes.values(), ...layout.duplicates]) { lo = Math.min(lo, n.u); hi = Math.max(hi, n.u); }
  const attrs = `fill="none" stroke="red" stroke-width="0.75" stroke-dasharray="4 3"`;
  const out: string[] = [];
  for (let d = 0; d <= b.maxDepth; d++) out.push(trackPath(lo, hi, d * b.geom.ringGap, b.geom, attrs));
  return out;
}

// ── Main export ───────────────────────────────────────────────────────────────

export function exportUShapeSvg(pedigree: Pedigree, options: SvgExportOptions = {}): string {
  return renderUShape(pedigree, options).svg;
}

/**
 * The figure and the layout it was drawn from, from one layout pass: the
 * editor's U-shape view (#220) needs both, to count who is drawn. `layout`
 * is null, and the SVG an empty white box, when there is nobody to descend from.
 */
export function renderUShape(pedigree: Pedigree, options: SvgExportOptions = {}): { svg: string; layout: UShapeLayout | null } {
  const working = options.deidentify ? deidentify(pedigree, options) : drawnPedigree(pedigree);
  // De-identified, the names are pedigree numbers, written in regular weight.
  const b = build(working, { partners: options.uShapePartners, nameWeight: options.deidentify || options.deidentified ? "regular" : "bold" });
  if (!b) {
    return { layout: null, svg: EMPTY_FIGURE_SVG };
  }
  const layout = toLayout(working, b);

  // Everything hangs off the symbols, so the bounds are the symbol centres plus
  // room for the furthest thing attached to one: the label or the proband arrow.
  const reach = Math.max(
    HALF + LABEL_REACH_MARGIN + b.labelLines * LABEL_LINE_HEIGHT,
    (HALF + PROBAND_TAIL) * Math.SQRT2,
  );
  const padding = options.padding ?? DEFAULT_PADDING;
  const margin = reach + padding;
  const titleH = options.title ? TITLE_BAND_HEIGHT : 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of [...layout.nodes.values(), ...layout.duplicates]) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
  }
  const legend = options.key === false ? { width: 0, height: 0, markup: [] } : exportKeyMarkup(working, padding, 0, { duplicates: layout.duplicates.length > 0 });
  const titleW = options.title ? titleWidth(options.title) + 2 * padding : 0;
  // The key goes in afterwards (`withKey`), growing the figure only by what
  // its free space lacks, in width too.
  const drawingW = maxX - minX + 2 * margin;
  const width = Math.ceil(Math.max(drawingW, titleW));
  // A title wider than the drawing widens the figure; the drawing is centred under it.
  const shiftX = (width - drawingW) / 2;
  const height = Math.ceil(maxY - minY + 2 * margin + titleH);

  const title = (figureWidth: number) => options.title ? [`<g class="chart-title">${svgMarkup(<ChartTitle title={options.title} x={figureWidth / 2} y={padding / 2 + TITLE_BASELINE} />)}</g>`] : [];
  const out: string[] = [];
  out.push(`<g transform="translate(${r(margin - minX + shiftX)} ${r(margin - minY + titleH)})">`);
  if (options.debugSpine) out.push(...renderDebugTracks(b, layout));
  out.push(...renderConnectors(b, layout, working));
  out.push(...renderSymbols(working, b, layout, options.personIds));
  out.push(`<g class="consanguinity-labels">`, ...renderCoupleLabels(layout.coupleLabels), `</g>`);
  out.push(`</g>`);
  return { svg: withKey(out, title, { width, height }, `<defs>${svgMarkup(<ProbandMarkerDef />)}</defs>`, legend, padding, options.keyPosition).svg, layout };
}
