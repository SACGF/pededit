import { describe, it, expect, beforeEach } from "vitest";
import type { Pedigree, Zygosity } from "@pedigree-editor/layout-engine";
import { twinForkMarks } from "../sibshipPath";
import { TWIN_PROVEN_BELOW_BAR, zygositiesInUse } from "../twins";
import { exportSvg } from "../../io/svg/svgExporter";
import { exportUShapeSvg } from "../../io/svg/uShapeExporter";
import { lintExport } from "../../io/svg/exportLint";
import { exportKeyMarkup } from "../exportKey";
import { exportCsv } from "../../io/csv/exporter";
import { exportJson, importJson } from "../../io/json";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { expectOneUndoStep } from "../../store/__tests__/undoSteps";
import { F, M, build, couple } from "../../fixtures/features";

/** f = m with twins a and b of the given zygosity, proven or not, and c. */
const family = (zygosity: Zygosity, proven?: boolean): Pedigree => build(
  [M("f"), F("m"), M("a"), M("b"), F("c")],
  [couple("p", "f", "m", { twins: [{ members: ["a", "b"], zygosity, ...(proven ? { proven } : {}) }] })],
  { p: ["a", "b", "c"] },
);

const stars = (svg: string) => svg.match(/>\*<\/text>/g)?.length ?? 0;

describe("proven zygosity: an asterisk by the twin fork (#112)", () => {
  const kids = (zygosity: Zygosity, proven?: boolean) => [
    { x: 0, y: 120, twinSet: "t", zygosity, proven },
    { x: 80, y: 120, twinSet: "t", zygosity, proven },
    { x: 160, y: 120 },
  ];

  it("dizygotic: one * in the middle of the fork, where a ? would go", () => {
    expect(twinForkMarks({ coupleY: 0, children: kids("dizygotic", true) })).toEqual([{ kind: "proven", x: 40, y: 80 }]);
    expect(twinForkMarks({ coupleY: 0, children: kids("dizygotic") })).toEqual([]);
  });

  it("monozygotic: the bar, and the * below it", () => {
    expect(twinForkMarks({ coupleY: 0, children: kids("monozygotic", true) })).toEqual([
      { kind: "bar", segment: [20, 80, 60, 80] },
      { kind: "proven", x: 40, y: 80 + TWIN_PROVEN_BELOW_BAR },
    ]);
  });

  it("unknown zygosity cannot be proven: no *", () => {
    expect(twinForkMarks({ coupleY: 0, children: kids("unknown", true) })).toEqual([{ kind: "question", x: 40, y: 80 }]);
    expect(stars(exportSvg(family("unknown", true), { key: false }))).toBe(0);
  });

  it("both exports draw one * and the key says what it means", () => {
    for (const z of ["monozygotic", "dizygotic"] as const) {
      const p = family(z, true);
      expect(stars(exportSvg(p, { key: false })), z).toBe(1);
      expect(stars(exportUShapeSvg(p, { key: false })), z).toBe(1);
      expect(stars(exportSvg(family(z), { key: false })), z).toBe(0);
      expect(lintExport(p), z).toEqual([]);
      expect([...zygositiesInUse(p)]).toEqual([`${z}*`]);
    }
    const key = exportKeyMarkup(family("dizygotic", true), 0, 0).markup.join("");
    expect(key).toContain("Dizygotic twins, zygosity proven (*)");
  });

  it("the CSV says which twins are proven; JSON keeps it", () => {
    const csv = exportCsv(family("monozygotic", true)).split("\n");
    const col = csv[0]!.split(",").indexOf("zygosity_proven");
    expect(col).toBeGreaterThan(0);
    expect(csv.find(l => l.includes('"a"'))!.split(",")[col]).toBe('"yes"');
    expect(csv.find(l => l.includes('"c"'))!.split(",")[col]).toBe('""');
    const back = importJson(exportJson(family("dizygotic", true))).pedigree;
    expect(back!.partnerships[0]!.twins).toEqual([{ members: ["a", "b"], zygosity: "dizygotic", proven: true }]);
  });

  describe("store", () => {
    const store = () => usePedigreeStore.getState();
    const set = () => store().pedigree.partnerships[0]!.twins![0]!;
    beforeEach(() => store().initialize(family("monozygotic")));

    it("setTwinsProven marks the set in one undo step and clears it with no key left", () => {
      expectOneUndoStep(() => store().setTwinsProven("b", true));
      expect(set().proven).toBe(true);
      expectOneUndoStep(() => store().setTwinsProven("a", false));
      expect("proven" in set()).toBe(false);
    });

    it("changing the set's zygosity keeps it proven", () => {
      store().setTwinsProven("a", true);
      expect(store().setTwins("p", ["a", "b"], "dizygotic")).toBeNull();
      expect(set()).toEqual({ members: ["a", "b"], zygosity: "dizygotic", proven: true });
    });
  });
});
