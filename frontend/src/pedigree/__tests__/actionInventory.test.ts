import { describe, expect, it } from "vitest";
import {
  ACTIONS, FIELD_TABLE, GROUP_TABLE, NOT_ON_BATCH_TAB, RELATION_TABLE, SCOPE_TABLE, SHARED_REACH, STORE_ACTIONS, cellActions, selectionTargets,
  storeReach, type ActionId, type Cell,
} from "../actionInventory";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { F, M, build, couple } from "../../fixtures/features";

// #243: the inventory of actions, and the tests that fail on an unexplained hole.

const isAction = (id: unknown): id is ActionId => typeof id === "string" && Object.hasOwn(ACTIONS, id);
const cells = (): [string, Cell][] => [
  ...Object.entries(RELATION_TABLE).flatMap(([row, verbs]) => Object.entries(verbs).map(([v, c]) => [`relation ${row} / ${v}`, c] as [string, Cell])),
  ...Object.entries(FIELD_TABLE).flatMap(([row, reach]) => Object.entries(reach).map(([r, c]) => [`field ${row} / ${r}`, c] as [string, Cell])),
  ...Object.entries(GROUP_TABLE).flatMap(([row, reach]) => Object.entries(reach).map(([r, c]) => [`group ${row} / ${r}`, c] as [string, Cell])),
  ...Object.entries(SCOPE_TABLE).flatMap(([verb, scopes]) => Object.entries(scopes).map(([s, c]) => [`scope ${verb} / ${s}`, c] as [string, Cell])),
];

describe("the four tables", () => {
  it("every cell is an action of the inventory or a written reason", () => {
    for (const [where, cell] of cells()) {
      if (typeof cell === "object" && !Array.isArray(cell)) {
        expect(cell.reason.trim().length, where).toBeGreaterThan(10);
        continue;
      }
      const ids = cellActions(cell);
      expect(ids.length, where).toBeGreaterThan(0);
      for (const id of ids) expect(isAction(id), `${where}: ${id}`).toBe(true);
    }
  });

  it("every action that adds or links names its inverse, an action of the inventory, or a reason", () => {
    const adds = Object.entries(ACTIONS).filter(([id]) => /\.(add|setParents|makePartners|twins$)/.test(id) || id.endsWith("Partners"));
    expect(adds.length).toBeGreaterThan(10);
    for (const [id, spec] of adds) {
      const inv = (spec as { inverse?: unknown }).inverse;
      expect(inv, `${id} has no inverse`).toBeDefined();
      if (typeof inv === "string") expect(isAction(inv), `${id}: ${inv}`).toBe(true);
      else expect((inv as { reason: string }).reason.length, id).toBeGreaterThan(10);
    }
  });

  it("every action of the inventory is in a table or reached by the store table, so none is orphaned", () => {
    const named = new Set<string>([
      ...cells().flatMap(([, c]) => cellActions(c)),
      ...Object.values(STORE_ACTIONS).flatMap(storeReach),
      ...Object.values(ACTIONS).map(a => (a as { inverse?: unknown }).inverse).filter(isAction),
    ]);
    expect(Object.entries(ACTIONS).filter(([id, a]) => !named.has(id) && !(a as { view?: true }).view).map(([id]) => id)).toEqual([]);
  });
});

const surfaces = (id: ActionId): readonly string[] => ACTIONS[id].surfaces;
const tableActions = (table: Record<string, Record<string, Cell>>, column?: string) =>
  new Set(Object.values(table).flatMap(row => Object.entries(row).filter(([c]) => !column || c === column).flatMap(([, cell]) => cellActions(cell))));

describe("every action answers where else it applies (#279)", () => {
  it("every person action that is not a relation, a scope, a twin field or a view is a row of the field table, so it says whether it applies to several", () => {
    const placed = new Set<string>([...tableActions(RELATION_TABLE), ...tableActions(SCOPE_TABLE), ...tableActions(FIELD_TABLE, "one"), ...tableActions(GROUP_TABLE, "member")]);
    const loose = Object.entries(ACTIONS)
      .filter(([id, a]) => a.target === "person" && !(a as { view?: true }).view && !placed.has(id))
      .map(([id]) => id);
    expect(loose).toEqual([]);
  });

  it("every action of a couple, siblings or a twin set is a cell of the group table", () => {
    const placed = new Set<string>(tableActions(GROUP_TABLE));
    const loose = Object.entries(ACTIONS)
      .filter(([id, a]) => ["couple", "siblings", "twinSet"].includes(a.target) && !placed.has(id))
      .map(([id]) => id);
    expect(loose).toEqual([]);
  });

  it("what one member reaches on their Person tab or menu, the whole couple or twin set reaches on its own", () => {
    for (const [row, { member, whole }] of Object.entries(GROUP_TABLE)) {
      const m = cellActions(member).flatMap(surfaces);
      const w = cellActions(whole).flatMap(surfaces);
      if (m.includes("personTab")) expect(w, `${row}: on one member's Person tab, so on the selection's`).toContain("batchTab");
      if (m.includes("menu") || m.includes("coupleMenu")) {
        expect(w.some(s => s === "batchMenu" || s === "coupleMenu"), `${row}: in one member's menu, so in the selection's`).toBe(true);
      }
    }
  });
});

describe("fields for several people", () => {
  it("each is in the more menu and on the Person tab's form for several, or says why it is not on the form (#254)", () => {
    for (const [flag, reach] of Object.entries(FIELD_TABLE)) {
      for (const id of cellActions(reach.several)) {
        expect(surfaces(id), `${flag}: ${id}`).toContain("batchMenu");
        const why = NOT_ON_BATCH_TAB[id];
        if (why === undefined) expect(surfaces(id), `${flag}: ${id}`).toContain("batchTab");
        else {
          expect(why.length, id).toBeGreaterThan(10);
          expect(surfaces(id), `${id} is on the form and has a reason not to be`).not.toContain("batchTab");
        }
      }
    }
  });
});

describe("store actions", () => {
  it("every edit action of the store is reached by an inventory action or explained as internal", () => {
    const state = usePedigreeStore.getState() as unknown as Record<string, unknown>;
    for (const [name, reach] of Object.entries(STORE_ACTIONS)) {
      expect(typeof state[name], `${name} is not a store action`).toBe("function");
      if (typeof reach === "object" && !Array.isArray(reach)) expect(reach.internal.length, name).toBeGreaterThan(10);
      else for (const id of storeReach(reach)) expect(isAction(id), `${name}: ${id}`).toBe(true);
    }
  });
});

describe("one store action per inventory action (#279)", () => {
  it("an inventory action reached by two store actions is listed with why, and every listed one is", () => {
    const by = new Map<string, string[]>();
    for (const [name, reach] of Object.entries(STORE_ACTIONS)) for (const id of storeReach(reach)) by.set(id, [...(by.get(id) ?? []), name]);
    const shared = [...by].filter(([, names]) => names.length > 1).map(([id]) => id).sort();
    expect(shared).toEqual(Object.keys(SHARED_REACH).sort());
    for (const why of Object.values(SHARED_REACH)) expect(why!.length).toBeGreaterThan(10);
  });
});

describe("selectionTargets", () => {
  const p = build(
    [M("gf"), F("gm"), M("a"), F("b"), M("c"), F("x"), M("y")],
    [couple("p0", "gf", "gm"), couple("pa", "a", "x")],
    { p0: ["a", "b", "c"] },
  );
  const kinds = (ids: string[], line?: string) => selectionTargets(p, ids, line).map(t => t.kind);

  it("one person is a person and each couple they are in", () => {
    expect(selectionTargets(p, ["a"])).toEqual([{ kind: "person", id: "a" }, { kind: "couple", partnershipId: "pa" }]);
    expect(kinds(["y"])).toEqual(["person"]);
  });
  it("two partners are a couple and people", () => {
    expect(kinds(["a", "x"])).toEqual(["couple", "people"]);
  });
  it("two unrelated people are a pair and people", () => {
    expect(kinds(["x", "y"])).toEqual(["pair", "people"]);
  });
  it("two brothers are siblings, a pair and people; three siblings are siblings and people", () => {
    expect(kinds(["a", "c"])).toEqual(["siblings", "pair", "people"]);
    expect(selectionTargets(p, ["a", "b", "c"])[0]).toEqual({ kind: "siblings", partnershipId: "p0", ids: ["a", "b", "c"] });
    expect(kinds(["a", "b", "c"])).toEqual(["siblings", "people"]);
  });
  it("exactly the members of a twin set are siblings and that set too; part of it is not the set", () => {
    const t = build(
      [M("gf"), F("gm"), F("a"), F("b"), M("c")],
      [couple("p0", "gf", "gm")],
      { p0: ["a", "b", "c"] },
    );
    t.partnerships[0]!.twins = [{ members: ["a", "b"], zygosity: "monozygotic" }];
    expect(selectionTargets(t, ["b", "a"]).map(x => x.kind)).toEqual(["siblings", "twinSet", "pair", "people"]);
    expect(selectionTargets(t, ["a", "b", "c"]).map(x => x.kind)).toEqual(["siblings", "people"]);
    expect(selectionTargets(t, ["a", "c"]).map(x => x.kind)).toEqual(["siblings", "pair", "people"]);
  });
  it("a couple line with nothing selected is that couple", () => {
    expect(selectionTargets(p, [], "p0")).toEqual([{ kind: "couple", partnershipId: "p0" }]);
    expect(selectionTargets(p, [])).toEqual([]);
  });
});
