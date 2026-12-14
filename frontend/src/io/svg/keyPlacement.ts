/**
 * Where the key goes in an exported figure (#241, #284): at one of eight
 * points round the edge, in the chart's free space when there is room, the
 * figure growing at that edge only by what is missing. One rule for the
 * standard and the U-shape figure: each draws itself without the key, this
 * reads back what it drew (`drawnBoxes`), and `placeKey` puts the key in.
 *
 * At the top or bottom the key's left or right edge is on the figure's
 * padding, or it is centred across the figure. Over the key's width (and
 * half the padding either side), the drawn thing nearest the chosen edge
 * decides: the key sits against that edge when the gap holds the key plus
 * half the padding, the clearance the band under the chart had; otherwise
 * the figure grows at that edge by the shortfall. At the left or right the
 * same rule is turned sideways, over the key's height, with the key centred
 * on the chart's height. Only a clear run to the edge counts, so the key
 * never goes into a pocket enclosed by lines.
 *
 * The figure is drawn as wide as the chart and the title only: a key above
 * or below a narrower chart widens it, at the side away from the key's edge
 * (both sides for a centred key), and the title stays centred.
 *
 * The title stays the figure's top line: a top key goes under it, between
 * the title and the chart, and growing the figure there moves only the
 * chart down.
 */
import { LABEL_CHAR_WIDTH, LABEL_FONT_SIZE, NAME_CHAR_WIDTH, textWidth } from "../../pedigree/labels";
import { IDENTITY, TEXT_ASCENT, TEXT_DESCENT, apply, attrsOf, circlePolyline, mul, num, parseTransform, pathPolylines, type M, type P } from "./svgGeometry";
import { ARROWHEAD_SIZE } from "../../pedigree/proband";
import type { KeyPosition } from "./types";

/** The key's stored box is rounded, so it may reach this far past the figure's edge. */
const FIGURE_EDGE_TOLERANCE = 0.5;

/** Every position. */
export const KEY_POSITIONS: readonly KeyPosition[] = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"];

/**
 * The positions Auto chooses from, in the order the best one is chosen on a
 * tie: bottom left first, where the key was before corners. Not the middle
 * of the top or bottom: free space there is inside the chart, between its
 * branches, where the key reads as part of the family.
 */
const AUTO_POSITIONS: readonly KeyPosition[] = ["bottom-left", "bottom-right", "top-left", "top-right", "left", "right"];

/** Which edge of the figure a position is on, and where along it: `start` is left or top. */
function edgeOf(position: KeyPosition): { edge: "top" | "bottom" | "left" | "right"; along: "start" | "middle" | "end" } {
  if (position === "left" || position === "right") return { edge: position, along: "middle" };
  const [edge, side] = position.split("-") as ["top" | "bottom", "left" | "right" | undefined];
  return { edge, along: side === "left" ? "start" : side === "right" ? "end" : "middle" };
}

// The figure exported for a pedigree with nobody to draw: a white box.
const EMPTY_FIGURE_WIDTH = 200;
const EMPTY_FIGURE_HEIGHT = 100;
export const EMPTY_FIGURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${EMPTY_FIGURE_WIDTH}" height="${EMPTY_FIGURE_HEIGHT}">
  <rect width="${EMPTY_FIGURE_WIDTH}" height="${EMPTY_FIGURE_HEIGHT}" fill="white"/>
</svg>`;

/** An axis-aligned box in figure coordinates. */
export interface Box { x1: number; y1: number; x2: number; y2: number }

/**
 * The box of everything a figure draws, outside the key: lines, symbols,
 * marks and text (estimated as the layout estimates it, bold names wider),
 * with every transform applied, so the U-shape's turned symbols and text
 * are boxed where they land. White fills with no stroke (the background
 * and text backings) draw nothing of their own and are left out; so is
 * what is inside a clipped group (a symbol's sections stay inside its
 * outline, which is boxed itself).
 */
export function drawnBoxes(svg: string): Box[] {
  const out: Box[] = [];
  const stack: { m: M; skip: boolean }[] = [{ m: IDENTITY, skip: false }];
  const top = () => stack[stack.length - 1]!;
  const re = /<text\b([^>]*)>([^]*?)<\/text>|<(\/?)(g|line|path|rect|circle|ellipse|polygon|polyline|clipPath|defs|marker)\b([^>]*?)(\/?)>/g;
  const push = (pts: P[], pad: number) => {
    if (pts.length === 0) return;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    out.push({ x1: Math.min(...xs) - pad, y1: Math.min(...ys) - pad, x2: Math.max(...xs) + pad, y2: Math.max(...ys) + pad });
  };
  for (const match of svg.matchAll(re)) {
    if (match[1] !== undefined) {
      if (top().skip) continue;
      const a = attrsOf(match[1]);
      const text = match[2]!.replace(/<title>[^]*?<\/title>/g, "").replace(/<[^>]*>/g, "").replace(/&#?[a-z0-9]+;/gi, "x");
      if (!text.trim()) continue;
      const size = num(a, "font-size") || LABEL_FONT_SIZE;
      const bold = a["font-weight"] === "bold" ? NAME_CHAR_WIDTH / LABEL_CHAR_WIDTH : 1;
      // `textWidth` is the width at LABEL_FONT_SIZE.
      const w = textWidth(text) * size / LABEL_FONT_SIZE * bold;
      const x = num(a, "x"), y = num(a, "y");
      const left = a["text-anchor"] === "end" ? x - w : a["text-anchor"] === "middle" ? x - w / 2 : x;
      const m = mul(top().m, parseTransform(a.transform));
      const boxTop = y - TEXT_ASCENT * size, boxBottom = y + TEXT_DESCENT * size;
      push([[left, boxTop], [left + w, boxTop], [left + w, boxBottom], [left, boxBottom]].map(p => apply(m, p as P)), 0);
      continue;
    }
    const [closing, tag, rawAttrs, selfClosing] = [match[3], match[4]!, match[5]!, match[6]];
    const group = tag === "g" || tag === "clipPath" || tag === "defs" || tag === "marker";
    if (group && closing) { if (stack.length > 1) stack.pop(); continue; }
    if (closing) continue;
    const a = attrsOf(rawAttrs);
    if (group) {
      if (selfClosing) continue;
      const parent = top();
      const skip = parent.skip || tag !== "g" || a.class === "pedigree-key" || !!a["clip-path"];
      stack.push({ m: mul(parent.m, parseTransform(a.transform)), skip });
      continue;
    }
    if (top().skip || a["clip-path"]) continue;
    const stroke = a.stroke && a.stroke !== "none" ? num(a, "stroke-width") || 1 : 0;
    const filled = !!a.fill && a.fill !== "none" && a.fill !== "white" && a.fill !== "transparent";
    if (!stroke && !filled) continue;
    // An arrowhead (`marker-end`) reaches past the line's end by its length.
    const pad = stroke / 2 + (a["marker-end"] ? ARROWHEAD_SIZE * Math.max(1, stroke) : 0);
    const m = mul(top().m, parseTransform(a.transform));
    const at = (pts: P[]) => pts.map(p => apply(m, p));
    if (tag === "line") push(at([[num(a, "x1"), num(a, "y1")], [num(a, "x2"), num(a, "y2")]]), pad);
    else if (tag === "rect") {
      const x = num(a, "x"), y = num(a, "y"), w = num(a, "width"), h = num(a, "height");
      push(at([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), pad);
    } else if (tag === "circle") push(at(circlePolyline(num(a, "cx"), num(a, "cy"), num(a, "r"))), pad);
    else if (tag === "ellipse") {
      const cx = num(a, "cx"), cy = num(a, "cy"), rx = num(a, "rx"), ry = num(a, "ry");
      push(at([[cx - rx, cy - ry], [cx + rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry]]), pad);
    } else if (tag === "polygon" || tag === "polyline") {
      const v = (a.points ?? "").trim().split(/[\s,]+/).map(Number);
      const pts: P[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i]!, v[i + 1]!]);
      push(at(pts), pad);
    } else if (tag === "path") for (const pl of pathPolylines(a.d ?? "")) push(at(pl), pad);
  }
  return out;
}

/** Where the key goes and how much the figure grows at each edge. */
export interface KeyPlace {
  position: KeyPosition;
  /** The key's top left corner, in the grown figure. */
  x: number;
  y: number;
  /** Added under the title: the chart moves down by this much. */
  growTop: number;
  /** Added at the bottom. */
  growBottom: number;
  /** Added at the left: the chart and the title move right by this much. */
  growLeft: number;
  /** Added at the right. */
  growRight: number;
}

/**
 * The key, `key` wide and high, at `position` in a figure `figure` in size
 * that draws `boxes`, `padding` from its edges. `top` is the highest the
 * key may start: under the title when there is one.
 */
export function placeKey(
  boxes: Box[], figure: { width: number; height: number }, key: { width: number; height: number },
  padding: number, position: KeyPosition, top = padding,
): KeyPlace {
  const { edge, along } = edgeOf(position);
  const clear = padding / 2;
  if (edge === "left" || edge === "right") {
    // Centred on the chart's height, never above `top`; a key taller than
    // the room under `top` grows the bottom.
    const chartTop = Math.min(...boxes.map(b => b.y1)), chartBottom = Math.max(...boxes.map(b => b.y2));
    const y = boxes.length ? Math.max(top, (chartTop + chartBottom - key.height) / 2) : top;
    const growBottom = Math.max(0, Math.ceil(y + key.height + padding - figure.height));
    const over = boxes.filter(b => b.y2 > y - clear && b.y1 < y + key.height + clear);
    if (edge === "left") {
      const nearest = Math.min(Infinity, ...over.map(b => b.x1));
      const free = (over.length ? nearest - clear : figure.width - padding) - padding;
      const grow = Math.max(0, Math.ceil(key.width - free));
      return { position, x: padding, y, growTop: 0, growBottom, growLeft: grow, growRight: 0 };
    }
    const nearest = Math.max(-Infinity, ...over.map(b => b.x2));
    const free = figure.width - padding - (over.length ? nearest + clear : padding);
    const grow = Math.max(0, Math.ceil(key.width - free));
    return { position, x: figure.width + grow - padding - key.width, y, growTop: 0, growBottom, growLeft: 0, growRight: grow };
  }

  // A chart narrower than the key: the figure widens away from the key's edge.
  const widen = Math.max(0, Math.ceil(key.width + 2 * padding - figure.width));
  const growLeft = along === "end" ? widen : along === "middle" ? Math.floor(widen / 2) : 0;
  const growRight = widen - growLeft;
  const width = figure.width + widen;
  const x = along === "start" ? padding : along === "end" ? width - padding - key.width : (width - key.width) / 2;
  const over = boxes.filter(b => b.x2 + growLeft > x - clear && b.x1 + growLeft < x + key.width + clear);
  if (edge === "bottom") {
    const lowest = Math.max(-Infinity, ...over.map(b => b.y2));
    const free = figure.height - padding - (over.length ? lowest + clear : top);
    const grow = Math.max(0, Math.ceil(key.height - free));
    return { position, x, y: figure.height + grow - padding - key.height, growTop: 0, growBottom: grow, growLeft, growRight };
  }
  const highest = Math.min(Infinity, ...over.map(b => b.y1));
  const free = (over.length ? highest - clear : figure.height - padding) - top;
  const grow = Math.max(0, Math.ceil(key.height - free));
  return { position, x, y: top, growTop: grow, growBottom: 0, growLeft, growRight };
}

/**
 * The position that grows the figure's longer side least, then its area,
 * or `position` when one is asked for (`AUTO_POSITIONS` for which are
 * considered). A figure is scaled to fit a page or a slide, so its longer
 * side decides how small the chart comes out: a wide chart keeps its key
 * above or below, which costs nothing until the figure is square, and a
 * tall one has it beside. A top key that grows the figure moves the whole
 * chart down, so it counts a band of half the padding (the key's
 * clearance) more than it adds: it wins only on a real saving, not on
 * where text boxes start. `AUTO_POSITIONS` order on a tie.
 */
export function chooseKeyPlace(
  boxes: Box[], figure: { width: number; height: number }, key: { width: number; height: number },
  padding: number, position?: KeyPosition, top = padding,
): KeyPlace {
  if (position) return placeKey(boxes, figure, key, padding, position, top);
  let best: KeyPlace | null = null, bestCost = [Infinity, Infinity];
  for (const p of AUTO_POSITIONS) {
    const place = placeKey(boxes, figure, key, padding, p, top);
    const width = figure.width + place.growLeft + place.growRight;
    const height = figure.height + place.growTop + place.growBottom + (place.growTop > 0 ? padding / 2 : 0);
    const cost = [Math.max(width, height), width * height];
    if (cost[0]! < bestCost[0]! || (cost[0] === bestCost[0] && cost[1]! < bestCost[1]!)) { best = place; bestCost = cost; }
  }
  return best!;
}

/**
 * A figure's SVG with the key put in: `body` is the chart, everything inside
 * the `<svg>` but the background and the title, drawn for a figure `figure`
 * in size, as wide as the chart and title need; `title` the title's markup
 * for a figure of a given width (the key may widen it), or empty; and `keyMarkup` the key
 * drawn with its left edge at x = `padding`, top at 0
 * (`exportKeyMarkup(pedigree, padding, 0)`). The key's group says its
 * position (`data-key-position`) for the export dialog, and its box
 * (`data-box`: x, y, width, height) for the lint.
 */
export function withKey(
  body: string[], titleFor: (width: number) => string[], figure: { width: number; height: number }, defs: string,
  key: { markup: string[]; width: number; height: number }, padding: number, position?: KeyPosition,
): { svg: string; position?: KeyPosition } {
  const doc = (width: number, height: number, inner: string[]) => [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"`,
    `     viewBox="0 0 ${width} ${height}">`,
    defs,
    `<rect width="${width}" height="${height}" fill="white"/>`,
    ...inner,
    `</svg>`,
  ].join("\n");
  const title = titleFor(figure.width);
  const chart = drawnBoxes(doc(figure.width, figure.height, body));
  const titleBoxes = title.length ? drawnBoxes(`<svg>${title.join("\n")}</svg>`) : [];
  figure = trimBottom([...titleBoxes, ...chart], figure, padding);
  if (key.height <= 0) return { svg: doc(figure.width, figure.height, [...title, ...body]) };
  // A top corner's key starts under the title, with the key's clearance.
  const top = titleBoxes.length ? Math.max(padding, Math.ceil(Math.max(...titleBoxes.map(b => b.y2)) + padding / 2)) : padding;
  const place = chooseKeyPlace(chart, figure, key, padding, position, top);
  const width = figure.width + place.growLeft + place.growRight;
  const height = figure.height + place.growTop + place.growBottom;
  const moved = place.growTop > 0 || place.growLeft > 0 ? [`<g transform="translate(${place.growLeft} ${place.growTop})">`, ...body, `</g>`] : body;

  const keyGroup = [
    `<g class="pedigree-key" data-key-position="${place.position}" data-box="${round(place.x)} ${round(place.y)} ${round(key.width)} ${round(key.height)}" transform="translate(${round(place.x - padding)} ${round(place.y)})">`,
    ...key.markup,
    `</g>`,
  ];
  return { svg: doc(width, height, [...titleFor(width), ...moved, ...keyGroup]), position: place.position };
}

/**
 * The figure ending `padding` under the lowest thing drawn. The exporters
 * size a figure from the scene's bounds, which allow under the lowest row
 * for the most lines of text anyone has; when the lowest row has fewer,
 * that room would be blank, under the chart or under a bottom corner's key.
 */
function trimBottom(boxes: Box[], figure: { width: number; height: number }, padding: number): { width: number; height: number } {
  if (boxes.length === 0) return figure;
  const lowest = Math.max(...boxes.map(b => b.y2));
  return { width: figure.width, height: Math.min(figure.height, Math.ceil(lowest + padding)) };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Where a figure put its key, read from the file; undefined when it has none. */
export function keyPositionOf(svg: string): KeyPosition | undefined {
  return /data-key-position="([a-z-]+)"/.exec(svg)?.[1] as KeyPosition | undefined;
}

/** The key's box in figure units (x, y, width, height), read from the file; undefined when it has none. */
export function keyBoxOf(svg: string): { x: number; y: number; width: number; height: number } | undefined {
  const box = /<g class="pedigree-key"[^>]*data-box="([^"]*)"/.exec(svg)?.[1];
  if (!box) return undefined;
  const [x, y, width, height] = box.split(" ").map(Number) as [number, number, number, number];
  return { x, y, width, height };
}

/**
 * The key of a figure against everything else it draws: a finding when the
 * key overlaps something or reaches outside the figure.
 */
export function keyPlacementProblems(svg: string): string[] {
  const box = keyBoxOf(svg);
  if (!box) return [];
  const { x, y, width: w, height: h } = box;
  const size = /<svg[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"/.exec(svg);
  const out: string[] = [];
  if (size && (x < 0 || y < 0 || x + w > Number(size[1]) + FIGURE_EDGE_TOLERANCE || y + h > Number(size[2]) + FIGURE_EDGE_TOLERANCE)) out.push("the key reaches outside the figure");
  const hit = drawnBoxes(svg).find(b => b.x2 > x && b.x1 < x + w && b.y2 > y && b.y1 < y + h);
  if (hit) out.push(`the key overlaps something drawn at (${Math.round(hit.x1)}, ${Math.round(hit.y1)})`);
  return out;
}
