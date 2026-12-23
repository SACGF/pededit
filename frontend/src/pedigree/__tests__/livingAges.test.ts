import { describe, expect, it } from "vitest";
import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";
import { F, build } from "../../fixtures/features";
import { exportKeyMarkup } from "../exportKey";
import { deidentify } from "../../io/svg/deidentify";
import { ageLines, ageText, livingAgeDay } from "../labels";

const today = new Date(2026, 11, 24);
const ped = (on: boolean, recordedOn?: string): Pedigree => ({
  ...build([F("a")], [], {}),
  canvasSettings: { nodesMoveable: false, snapToGrid: false, snapGridSize: 20, showLivingAges: on },
  ...(recordedOn ? { clinicalDetails: { recordedOn } } : {}),
});
const lines = (ind: Partial<Individual>, p = ped(true)) => ageLines({ ...F("a"), ...ind }, livingAgeDay(p, today));

describe("ages of living people (#301)", () => {
  it("are drawn only when the pedigree asks for them", () => {
    expect(lines({ dob: "1978-12-25" })).toEqual(["47y"]);
    expect(lines({ dob: "1978-12-24" })).toEqual(["48y"]);
    expect(lines({ dob: "2026-08-01" })).toEqual(["4 mo"]);
    expect(lines({ dob: "1978-12-25" }, ped(false))).toEqual(["b. 1978"]);
  });

  it("are counted to the date recorded, when that is a full date", () => {
    expect(lines({ dob: "1978-12-25" }, ped(true, "2020-01-01"))).toEqual(["41y"]);
    expect(lines({ dob: "1978-12-25" }, ped(true, "early 2020"))).toEqual(["47y"]);
    expect(ageText({ ...F("a"), dob: "1978-12-25" }, ped(true, "2020-01-01"))).toBe("41y");
  });

  it("say in the key which day they were counted to, only when one is drawn", () => {
    const key = (p: Pedigree) => exportKeyMarkup(p, 0, 0).markup.join("");
    const who = (ind: Partial<Individual>, p: Pedigree) => ({ ...p, individuals: [{ ...F("a"), ...ind }] });
    const recorded = ped(true, "2020-01-01");
    expect(key(who({ dob: "1978-12-25" }, recorded))).toMatch(/Ages as of:<\/tspan> 1 January 2020/);
    expect(key(who({ dob: "1978-12-25" }, ped(true)))).toContain(`${new Date().getFullYear()}`);
    expect(key(who({ dob: "1978-12-25" }, ped(false, "2020-01-01")))).not.toContain("Ages as of");
    expect(key(who({ dob: "1978" }, recorded))).not.toContain("Ages as of");
    expect(key(who({ dob: "1978-12-25", age: "50s" }, recorded))).not.toContain("Ages as of");
    expect(key(deidentify(who({ dob: "1978-12-25" }, recorded), { deidentify: true, ageBuckets: true }))).not.toContain("Ages as of");
  });

  it("leave everyone else as they were", () => {
    expect(lines({ dob: "1978" })).toEqual(["b. 1978"]);
    expect(lines({ dob: "1978-12-25", age: "50s" })).toEqual(["50s"]);
    expect(lines({ dob: "1978-12-25", deceased: true })).toEqual(["b. 1978"]);
    expect(lines({ dob: "1978-12-25", deceased: true, dod: "2000-12-25" })).toEqual(["d. 22y"]);
    expect(lines({ dob: "2030-01-01" })).toEqual(["b. 2030"]);
    expect(lines({ dob: "40s" })).toEqual(["40s"]);
  });
});
