import { describe, expect, it } from "vitest";
import { exportSvg } from "../../io/svg/svgExporter";
import { F, M, build, couple } from "../../fixtures/features";
import { currentDateOrder, dateLocale, withDateOrder, localeDateOrder, shownDate, typedDate } from "../dateOrder";
import { spelledDate } from "../../pedigree/dateRanges";

describe("date order", () => {
  it("follows the region", () => {
    expect(["en-AU", "en-GB", "de-DE"].map(localeDateOrder)).toEqual(["dmy", "dmy", "dmy"]);
    expect(localeDateOrder("en-US")).toBe("mdy");
    expect(["sv-SE", "ja-JP", undefined, "not a locale"].map(localeDateOrder)).toEqual(["ymd", "ymd", "ymd", "ymd"]);
  });

  it("finds the region when the first language names none", () => {
    const order = (languages: string[], own?: string) => localeDateOrder(dateLocale(languages, own));
    expect(order(["en"], "en-GB")).toBe("dmy");
    expect(order(["en"], "en-US")).toBe("mdy");
    expect(order(["en", "en-AU"], "en-US")).toBe("dmy");
    // The first language's own region wins over the browser's.
    expect(order(["en-AU", "en"], "en-US")).toBe("dmy");
    expect(order(["en-US", "en"], "en-GB")).toBe("mdy");
    // A region is never borrowed from another language.
    expect(order(["de", "en-US", "en"], "en-US")).toBe("dmy");
    expect(order([], "en-AU")).toBe("dmy");
    expect(order(["not a locale"], "en-US")).toBe("ymd");
    expect(order([])).toBe("ymd");
  });

  it("reads -, / and . the same, year first whatever the order", () => {
    for (const text of ["1980-04-03", "1980/04/03", "1980.4.3"]) {
      for (const order of ["dmy", "mdy", "ymd"] as const) expect(typedDate(text, order), text).toBe("1980-04-03");
    }
    for (const text of ["03/04/1980", "3-4-1980", " 03.04.1980 "]) {
      expect(typedDate(text, "dmy")).toBe("1980-04-03");
      expect(typedDate(text, "mdy")).toBe("1980-03-04");
    }
  });

  it("reads a year, and a month and year, in every order", () => {
    for (const order of ["dmy", "mdy", "ymd"] as const) {
      expect(typedDate("1980", order)).toBe("1980");
      expect(typedDate("4/1980", order)).toBe("1980-04");
    }
  });

  it("never guesses", () => {
    expect(typedDate("03/14/1980", "dmy")).toBeUndefined();
    expect(typedDate("14/03/1980", "mdy")).toBeUndefined();
    expect(typedDate("03/04/1980", "ymd")).toBeUndefined();
    for (const text of ["03/04/80", "31/04/1980", "about 1980", "1980-", "1/2/3/1980", ""]) expect(typedDate(text, "dmy"), text).toBeUndefined();
  });

  it("shows what it reads back as the same date", () => {
    for (const order of ["dmy", "mdy", "ymd"] as const) {
      for (const iso of ["1980", "1980-04", "1980-04-03"]) expect(typedDate(shownDate(iso, order), order)).toBe(iso);
    }
    expect(shownDate("1980-04-03", "dmy")).toBe("03/04/1980");
    expect(shownDate("spring 1980", "dmy")).toBe("spring 1980");
  });

  it("spells out the month", () => {
    expect(spelledDate("1980-04-03")).toBe("3 April 1980");
    expect(spelledDate("1980-04")).toBe("April 1980");
    expect(spelledDate("1980")).toBeUndefined();
  });

  it("is one order for every date in a figure: LMP, the date recorded and the date of the ages", () => {
    const p = { ...build([M("a", { dob: "1980-01-01" }), F("b"), F("c", { lifeStatus: "pregnancy", lmp: "2026-07-14" })], [couple("ab", "a", "b")], { ab: ["c"] }),
      canvasSettings: { nodesMoveable: false, snapToGrid: false, snapGridSize: 20, showLivingAges: true }, clinicalDetails: { recordedOn: "2026-11-16" } };
    const dates = (svg: string) => svg.match(/\b\d+[-/]\d+[-/]\d+\b/g)?.sort();
    expect(dates(exportSvg(p))).toEqual(["2026-07-14", "2026-11-16", "2026-11-16"]);
    expect(withDateOrder("dmy", () => dates(exportSvg(p)))).toEqual(["14/07/2026", "16/11/2026", "16/11/2026"]);
    expect(withDateOrder("mdy", () => dates(exportSvg(p)))).toEqual(["07/14/2026", "11/16/2026", "11/16/2026"]);
    expect(currentDateOrder()).toBe("ymd");
  });
});
