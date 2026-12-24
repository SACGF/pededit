import { afterEach, describe, expect, it, vi } from "vitest";
import type { Individual, Pedigree } from "@pedigree-editor/layout-engine";
import { F, build } from "../../fixtures/features";
import { exportKeyMarkup } from "../exportKey";
import { deidentify } from "../../io/svg/deidentify";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { keyRows } from "../keyRows";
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
    expect(key(who({ dob: "1978-12-25" }, recorded))).toMatch(/Ages as of:<\/tspan> 2020-01-01/);
    expect(key(who({ dob: "1978-12-25" }, ped(true)))).toContain(`${new Date().getFullYear()}`);
    expect(key(who({ dob: "1978-12-25" }, ped(false, "2020-01-01")))).not.toContain("Ages as of");
    expect(key(who({ dob: "1978-12-25" }, recorded))).not.toContain("approximate");
    expect(key(who({ dob: "1978" }, recorded))).toMatch(/Ages as of:<\/tspan> 2020-01-01/);
    expect(key(who({ dob: "1978" }, recorded))).toContain("approximate age, from a year or month of birth");
    expect(key(who({ dob: "2019" }, recorded))).not.toContain("Ages as of");
    expect(key(who({ dob: "1978", age: "~40" }, recorded))).not.toContain("approximate");
    expect(key(who({ dob: "1978-12-25", age: "50s" }, recorded))).not.toContain("Ages as of");
    expect(key(deidentify(who({ dob: "1978-12-25" }, recorded), { deidentify: true, ageBuckets: true }))).not.toContain("Ages as of");
  });

  it("are marked ~ when a year or month of birth leaves them a year out", () => {
    expect(lines({ dob: "1960" })).toEqual(["~66y"]);
    expect(lines({ dob: "1960-03" })).toEqual(["66y"]);
    expect(lines({ dob: "1960-12" })).toEqual(["~66y"]);
    expect(lines({ dob: "1960" }, ped(true, "2020-12-31"))).toEqual(["60y"]);
    expect(lines({ dob: "1960" }, ped(false))).toEqual(["b. 1960"]);
  });

  it("are not guessed for someone who could be under a year old", () => {
    expect(lines({ dob: "2024" })).toEqual(["~2y"]);
    expect(lines({ dob: "2025-03" })).toEqual(["1y"]);
    for (const dob of ["2025", "2025-12", "2026", "2026-03"]) expect(lines({ dob }), dob).toEqual([`b. ${dob.slice(0, 4)}`]);
  });

  it("leave everyone else as they were", () => {
    expect(lines({ dob: "1978", deceased: true })).toEqual(["b. 1978"]);
    expect(lines({ dob: "1978", age: "50s" })).toEqual(["50s"]);
    expect(lines({ dob: "2030" })).toEqual(["b. 2030"]);
    expect(lines({ dob: "1978-12-25", age: "50s" })).toEqual(["50s"]);
    expect(lines({ dob: "1978-12-25", deceased: true })).toEqual(["b. 1978"]);
    expect(lines({ dob: "1978-12-25", deceased: true, dod: "2000-12-25" })).toEqual(["d. 22y"]);
    expect(lines({ dob: "2030-01-01" })).toEqual(["b. 2030"]);
    expect(lines({ dob: "40s" })).toEqual(["40s"]);
  });
});

describe("the day a typed age was entered (#301)", () => {
  afterEach(() => { vi.useRealTimers(); });
  const row = (...people: Partial<Individual>[]) =>
    keyRows({ ...ped(false), individuals: people.map((x, n) => ({ ...F(`p${n}`), ...x })) }, "export").details.map(r => ("value" in r ? `${r.label}: ${r.value}` : ""));

  it("is kept when the age is typed, and goes with it", () => {
    vi.useFakeTimers({ now: today, toFake: ["Date"] });
    const store = () => usePedigreeStore.getState();
    store().initialize(ped(false));
    const a = () => store().pedigree.individuals[0]!;
    store().setAge("a", "50s");
    expect(a()).toMatchObject({ age: "50s", ageEnteredOn: "2026-12-24" });
    store().updateIndividual("a", { name: "Ann" });
    expect(a().ageEnteredOn).toBe("2026-12-24");
    store().setAge("a", "d. 72");
    expect(a().age).toBe("d. 72");
    expect("ageEnteredOn" in a()).toBe(false);
    store().setAge("a", " ");
    expect("age" in a()).toBe(false);
  });

  it("is in the key, as a range over several days", () => {
    expect(row({ age: "50s", ageEnteredOn: "2026-12-24" })).toEqual(["Ages entered on: 2026-12-24"]);
    expect(row({ age: "50s", ageEnteredOn: "2026-12-24" }, { age: "9", ageEnteredOn: "2026-02-01" })).toEqual(["Ages entered on: 2026-02-01 to 2026-12-24"]);
    expect(row({ age: "50s", ageEnteredOn: "2026-12-24" }, { age: "30" })).toEqual(["Ages entered on: 2026-12-24 (some not dated)"]);
  });

  it("is not claimed for ages at death or ages with no day", () => {
    expect(row({ age: "50s" })).toEqual([]);
    expect(row({ age: "d. 72", ageEnteredOn: "2026-12-24" }, { age: "72", deceased: true, ageEnteredOn: "2026-12-24" })).toEqual([]);
  });
});
