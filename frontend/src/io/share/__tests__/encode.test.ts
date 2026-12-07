import { describe, expect, it } from "vitest";
import { build, couple, F, M } from "../../../fixtures/features";
import { EXAMPLES } from "../../../data/examples";
import { decodeShareFragment, encodeShareFragment, shareLink, SHARED_PATH } from "../encode";

const family = build(
  [M("dad", { name: "Arthur" }), F("mum", { name: "Zoë Ångström", affected: true }), F("kid", { proband: true })],
  [couple("c", "dad", "mum")],
  { c: ["kid"] },
);

describe("share links (#40)", () => {
  it("carries the pedigree and its title through a round trip", async () => {
    const decoded = await decodeShareFragment(`#${await encodeShareFragment(family, "Smith family")}`);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.title).toBe("Smith family");
    expect(decoded.pedigree.individuals.find(i => i.id === "mum")?.name).toBe("Zoë Ångström");
    expect(decoded.pedigree.individuals.find(i => i.id === "kid")?.proband).toBe(true);
    expect(decoded.pedigree.parentOf).toEqual({ c: ["kid"] });
  });

  it("puts everything after # as data=, in URL-safe characters only", async () => {
    const link = await shareLink("https://example.org", family, "x");
    expect(link.startsWith(`https://example.org${SHARED_PATH}#data=`)).toBe(true);
    expect(link.split("#")[1]).toMatch(/^data=[A-Za-z0-9_-]+$/);
  });

  it("keeps the largest example to a few kilobytes", async () => {
    const largest = EXAMPLES.reduce((a, b) => (b.data.individuals.length > a.data.individuals.length ? b : a));
    const fragment = await encodeShareFragment(largest.data, largest.label);
    expect(fragment.length).toBeLessThan(12_000);
    const decoded = await decodeShareFragment(fragment);
    expect(decoded.ok && decoded.pedigree.individuals.length).toBe(largest.data.individuals.length);
  });

  it("says why a fragment cannot be read", async () => {
    expect(await decodeShareFragment("")).toEqual({ ok: false, reason: "missing" });
    expect(await decodeShareFragment("#data=")).toEqual({ ok: false, reason: "missing" });
    expect(await decodeShareFragment("#other=1")).toEqual({ ok: false, reason: "missing" });
    const good = await encodeShareFragment(family, "x");
    expect(await decodeShareFragment(good.slice(0, good.length - 20))).toEqual({ ok: false, reason: "corrupt" });
    expect(await decodeShareFragment("#data=!!!")).toEqual({ ok: false, reason: "corrupt" });
  });

  it("refuses a fragment that unpacks to something the JSON importer refuses", async () => {
    const bad = await encodeShareFragment({ individuals: "nope" } as never, "x");
    expect(await decodeShareFragment(bad)).toEqual({ ok: false, reason: "invalid" });
  });
});
