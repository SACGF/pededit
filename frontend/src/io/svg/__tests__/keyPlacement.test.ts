import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../../data/examples";
import { exportSvg } from "../svgExporter";
import { exportUShapeSvg } from "../uShapeExporter";
import { KEY_POSITIONS, keyPlacementProblems, keyPositionOf, placeKey, chooseKeyPlace, drawnBoxes } from "../keyPlacement";
import type { SvgExportOptions } from "../types";
import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";

// #241, #284: the key at a corner or the middle of an edge of the figure, in the chart's free space.

const height = (svg: string) => Number(/height="(\d+)"/.exec(svg)![1]);
const width = (svg: string) => Number(/width="(\d+)"/.exec(svg)![1]);
const CORNERS = ["bottom-left", "bottom-right", "top-left", "top-right"] as const;

/** A direct line of descent: `gens` generations, one child each, every child with a partner but the last: tall and narrow. */
function line(gens: number): Pedigree {
  const ind = (id: string, sex: "male" | "female", extra: Partial<Individual> = {}): Individual => ({ id, sex, affected: false, sibOrder: 0, name: id, notes: "", ...extra });
  const individuals = [ind("g0a", "male", { affected: true, deceased: true }), ind("g0b", "female", { carrier: true })];
  const partnerships = [{ id: "p0", individual1: "g0a", individual2: "g0b" }];
  const parentOf: Record<string, string[]> = {};
  for (let g = 1; g < gens; g++) {
    const child = ind(`g${g}a`, g % 2 ? "female" : "male", g === gens - 1 ? { affected: true, proband: true } : {});
    individuals.push(child);
    parentOf[partnerships[partnerships.length - 1]!.id] = [child.id];
    if (g === gens - 1) break;
    individuals.push(ind(`g${g}b`, g % 2 ? "male" : "female"));
    partnerships.push({ id: `p${g}`, individual1: child.id, individual2: `g${g}b` });
  }
  return { individuals, partnerships, parentOf, siblingOrder: { mode: "insertion", affectedFirst: false } };
}
const keyBox = (svg: string) => /data-box="([^"]*)"/.exec(svg)?.[1]!.split(" ").map(Number) as [number, number, number, number] | undefined;
const example = (label: string) => EXAMPLES.find(e => e.label === label)!.data;
type Exporter = (p: Parameters<typeof exportSvg>[0], o?: SvgExportOptions) => string;
const exporters: [string, Exporter][] = [["standard", exportSvg], ["U-shape", exportUShapeSvg]];
/** The height the key's band under the chart took before corners: the figure without a key, plus the key and half the padding. */
const bandHeight = (exp: Exporter, p: Parameters<typeof exportSvg>[0], svg: string) => height(exp(p, { key: false })) + keyBox(svg)![3] + 20;

describe("placeKey", () => {
  const figure = { width: 400, height: 300 }, key = { width: 100, height: 60 };
  it("sits against the edge when the free space holds it, and grows by the shortfall when it does not", () => {
    // Something drawn down to y 150 over the left: 300 - 40 - (150 + 20) = 90 free.
    const roomy = placeKey([{ x1: 40, y1: 40, x2: 200, y2: 150 }], figure, key, 40, "bottom-left");
    expect(roomy).toMatchObject({ x: 40, y: 200, growTop: 0, growBottom: 0 });
    // Down to y 200: 40 free, 20 short.
    const short = placeKey([{ x1: 40, y1: 40, x2: 200, y2: 200 }], figure, key, 40, "bottom-left");
    expect(short).toMatchObject({ growBottom: 20, y: 220 });
    // Nothing over the right side: no growth there.
    expect(placeKey([{ x1: 40, y1: 40, x2: 200, y2: 250 }], figure, key, 40, "bottom-right")).toMatchObject({ x: 260, growBottom: 0 });
  });

  it("starts a top corner's key at `top`, under the title, measuring the free space from there", () => {
    const boxes = [{ x1: 40, y1: 150, x2: 360, y2: 260 }];
    // 150 - 20 - 80 = 50 free under a title ending at 60: 10 short.
    expect(placeKey(boxes, figure, key, 40, "top-left", 80)).toMatchObject({ y: 80, growTop: 10 });
  });

  it("grows the top for a top corner, and picks the corner that grows least, bottom left on a tie", () => {
    const boxes = [{ x1: 40, y1: 40, x2: 360, y2: 260 }];
    expect(placeKey(boxes, figure, key, 40, "top-left")).toMatchObject({ y: 40, growTop: 80 });
    expect(chooseKeyPlace(boxes, figure, key, 40).position).toBe("bottom-left");
    const freeTopRight = [{ x1: 40, y1: 40, x2: 200, y2: 260 }, { x1: 200, y1: 150, x2: 360, y2: 260 }];
    expect(chooseKeyPlace(freeTopRight, figure, key, 40).position).toBe("top-right");
  });

  it("puts a side key centred on the chart's height, and grows that side by the shortfall", () => {
    // The chart from y 40 to 260; something drawn out to x 100 on the left over the key's height.
    const boxes = [{ x1: 100, y1: 40, x2: 360, y2: 260 }];
    // Centred: (40 + 260 - 60) / 2 = 120. Free on the left: 100 - 20 - 40 = 40, 60 short.
    expect(placeKey(boxes, figure, key, 40, "left")).toMatchObject({ x: 40, y: 120, growLeft: 60, growRight: 0, growTop: 0, growBottom: 0 });
    // On the right: 400 - 40 - (360 + 20) = -20 free, 120 short; the key on the padding of the grown figure.
    expect(placeKey(boxes, figure, key, 40, "right")).toMatchObject({ x: 400 + 120 - 40 - 100, growRight: 120 });
    // Only what is beside the key counts: a box above it leaves the side clear.
    expect(placeKey([{ x1: 0, y1: 40, x2: 400, y2: 100 }, { x1: 200, y1: 100, x2: 360, y2: 260 }], figure, key, 40, "left")).toMatchObject({ growLeft: 0 });
    // Never above `top`; a key taller than the room under it grows the bottom.
    expect(placeKey(boxes, figure, { width: 100, height: 260 }, 40, "left", 80)).toMatchObject({ y: 80, growBottom: 80 });
  });

  it("centres a top or bottom centre key, and widens a chart narrower than the key away from the key's edge", () => {
    expect(placeKey([], figure, key, 40, "bottom")).toMatchObject({ x: 150, growLeft: 0, growRight: 0 });
    const narrow = { width: 120, height: 300 };
    // 100 + 80 - 120 = 60 to add.
    expect(placeKey([], narrow, key, 40, "bottom-left")).toMatchObject({ x: 40, growLeft: 0, growRight: 60 });
    expect(placeKey([], narrow, key, 40, "top-right")).toMatchObject({ x: 40, growLeft: 60, growRight: 0 });
    expect(placeKey([], narrow, key, 40, "top")).toMatchObject({ x: 40, growLeft: 30, growRight: 30 });
  });

  it("Auto grows the longer side least: below a wide chart, beside a tall one, never at a centre", () => {
    const tall = { width: 200, height: 600 };
    // Filling the figure: below grows the longer side by 80, beside it does not grow it at all.
    expect(chooseKeyPlace([{ x1: 40, y1: 40, x2: 160, y2: 560 }], tall, key, 40).position).toBe("left");
    // Free at the bottom centre only: a corner still, growing.
    const freeCentre = [{ x1: 40, y1: 40, x2: 360, y2: 150 }, { x1: 40, y1: 150, x2: 120, y2: 260 }, { x1: 280, y1: 150, x2: 360, y2: 260 }];
    expect(placeKey(freeCentre, figure, key, 40, "bottom")).toMatchObject({ growBottom: 0 });
    expect(chooseKeyPlace(freeCentre, figure, key, 40).position).toBe("bottom-left");
  });

  it("boxes turned text where it lands", () => {
    const [b] = drawnBoxes(`<svg><g transform="translate(100 100) rotate(90)"><text x="0" y="0" text-anchor="middle" font-size="10">abcdefghij</text></g></svg>`);
    expect(b!.x2 - b!.x1).toBeLessThan(b!.y2 - b!.y1);
  });
});

describe("the key in every example (#241)", () => {
  for (const ex of EXAMPLES) {
    it(`${ex.label}: overlaps nothing at any corner, and the best corner is no taller than the band was`, () => {
      for (const [, exp] of exporters) {
        const best = exp(ex.data);
        if (!keyBox(best)) continue;
        expect(keyPlacementProblems(best)).toEqual([]);
        expect(height(best)).toBeLessThanOrEqual(bandHeight(exp, ex.data, best));
        for (const keyPosition of KEY_POSITIONS) {
          const svg = exp(ex.data, { keyPosition });
          expect(keyPositionOf(svg)).toBe(keyPosition);
          expect(keyPlacementProblems(svg), keyPosition).toEqual([]);
        }
      }
    });
  }

  it("the title stays the top line: a top corner's key goes under it, and the title does not move down", () => {
    const titleOf = (svg: string) => /<g class="chart-title">(.*?)<\/g>/.exec(svg)![1]!;
    const titleY = (svg: string) => /\by="([\d.]+)"/.exec(titleOf(svg))![1];
    const titleBottom = (svg: string) => Math.max(...drawnBoxes(`<svg><g>${titleOf(svg)}</g></svg>`).map(b => b.y2));
    for (const [name, exp] of exporters) {
      for (const ex of EXAMPLES) {
        const title = "A title for the figure";
        const bare = exp(ex.data, { title, key: false });
        for (const keyPosition of KEY_POSITIONS) {
          const svg = exp(ex.data, { title, keyPosition });
          if (!keyBox(svg)) continue;
          const label = `${name} ${ex.label} ${keyPosition}`;
          expect(titleY(svg), label).toBe(titleY(bare));
          expect(keyBox(svg)![1], label).toBeGreaterThan(titleBottom(svg));
          expect(keyPlacementProblems(svg), label).toEqual([]);
        }
      }
    }
  });

  it("House Targaryen: any corner costs no height", () => {
    const p = example("House Targaryen");
    const bare = height(exportSvg(p, { key: false }));
    for (const keyPosition of CORNERS) expect(height(exportSvg(p, { keyPosition })), keyPosition).toBe(bare);
  });

  it("a tall, narrow pedigree: Auto puts the key beside it, the figure no longer than without the key, and the title centred", () => {
    for (const [name, exp] of exporters) {
      const p = line(5);
      const bare = exp(p, { key: false });
      expect(height(bare), name).toBeGreaterThan(width(bare));
      const svg = exp(p, { title: "Five generations" });
      expect(["left", "right"], name).toContain(keyPositionOf(svg));
      expect(Math.max(width(svg), height(svg)), name).toBe(height(exp(p, { title: "Five generations", key: false })));
      expect(keyPlacementProblems(svg), name).toEqual([]);
      const titleX = Number(/<g class="chart-title">[^]*?\bx="([\d.]+)"/.exec(svg)![1]);
      expect(titleX, name).toBeCloseTo(width(svg) / 2, 0);
    }
  });

  it("a key wider than the chart widens the figure only when it goes above or below", () => {
    const p: Pedigree = { individuals: [{ id: "a", sex: "female", affected: true, deceased: true, proband: true, sibOrder: 0, name: "", notes: "" }], partnerships: [], parentOf: {}, siblingOrder: { mode: "insertion", affectedFirst: false } };
    const bare = width(exportSvg(p, { key: false }));
    const [, , keyW] = keyBox(exportSvg(p, { keyPosition: "bottom" }))!;
    expect(keyW + 80).toBeGreaterThan(bare);
    for (const keyPosition of ["bottom-left", "bottom", "top-right"] as const) expect(width(exportSvg(p, { keyPosition })), keyPosition).toBe(Math.ceil(keyW + 80));
    // Beside it, by the key's width and its clearance at most.
    expect(width(exportSvg(p, { keyPosition: "left" }))).toBeLessThanOrEqual(bare + keyW + 40);
  });

  it("Queen Victoria: the best corner costs much less than the band under the chart", () => {
    const p = example("Queen Victoria · haemophilia B");
    const svg = exportSvg(p);
    expect(height(svg) - height(exportSvg(p, { key: false }))).toBeLessThan((bandHeight(exportSvg, p, svg) - height(exportSvg(p, { key: false }))) / 2);
  });

  it("the key sits on the chosen edge, at its end or its middle", () => {
    const p = example("House Targaryen");
    for (const keyPosition of KEY_POSITIONS) {
      const svg = exportSvg(p, { keyPosition });
      const [x, y, w, h] = keyBox(svg)!;
      if (keyPosition.endsWith("left")) expect(x, keyPosition).toBeCloseTo(40, 0);
      else if (keyPosition.endsWith("right")) expect(width(svg) - x - w, keyPosition).toBeCloseTo(40, 0);
      else expect(x + w / 2, keyPosition).toBeCloseTo(width(svg) / 2, 0);
      if (keyPosition.startsWith("top")) expect(y, keyPosition).toBeCloseTo(40, 0);
      else if (keyPosition.startsWith("bottom")) expect(height(svg) - y - h, keyPosition).toBeCloseTo(40, 0);
      else expect(y, keyPosition).toBeGreaterThan(40);
    }
  });
});
