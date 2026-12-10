import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { FEATURE_FIXTURES } from "../../fixtures/features";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { ACTIONS, type ActionId, type Surface } from "../actionInventory";
import { childrenOf } from "../graph";
import { MoreMenuItems } from "../nodes/MoreMenu";
import { CoupleMenuItems } from "../nodes/CoupleMenuItems";
import { PersonForm } from "../../components/panel/PersonForm";
import { SelectionPanel } from "../../components/SelectionPanel";
import { PersonActions } from "../../components/PersonActions";

// #279: the surfaces against the inventory. Every surface that can be
// rendered here is, for every person, couple and kind of selection in the
// feature fixtures (which between them set every drawn field). Each control
// carries the action it performs (`actionAttrs`); the test fails on a
// control with none, on an action shown where the inventory does not say,
// and on an action the inventory puts on a surface that never shows it.
// The pill is rendered as the Person tab's row of its buttons
// (`PersonActions`); the shortcuts are not rendered. A problem's one-click
// fixes (`data-surface="problemFix"`) are a rule's data handed to
// `applyFix`, not inventory actions, and are skipped.

const RENDERED: Surface[] = ["pill", "menu", "personTab", "coupleMenu", "batchMenu", "batchTab"];
const CONTROLS = new Set(["button", "input", "select", "textarea"]);
const VOID = new Set(["input", "br", "img", "hr", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"]);

const store = () => usePedigreeStore.getState();

/** Static markup of `el` with the store holding `p` and `selected`, as menuGaps.test.tsx renders. */
function render(p: Pedigree, el: ReactElement, selected: string[]): string {
  store().initialize(p);
  store().setSelection(selected);
  const initial = usePedigreeStore.getInitialState();
  const saved = { ...initial };
  Object.assign(initial, store());
  try {
    return renderToStaticMarkup(el);
  } finally {
    Object.assign(initial, saved);
  }
}

interface Frame { tag: string; action?: string; chrome: boolean; surface?: string }

/**
 * The actions a render shows, by surface (a `data-surface` element hands
 * its part to that surface), and its controls that say no action.
 */
function controls(html: string, surface: Surface): { shown: [Surface, ActionId][]; bare: string[] } {
  const shown: [Surface, ActionId][] = [];
  const bare: string[] = [];
  const stack: Frame[] = [];
  const attr = (attrs: string, name: string) => new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s/]|$)`).exec(attrs);
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const [, close, tag, attrs] = m as unknown as [string, string, string, string];
    if (close) {
      const at = stack.map(f => f.tag).lastIndexOf(tag);
      if (at >= 0) stack.length = at;
      continue;
    }
    const frame: Frame = {
      tag,
      action: attr(attrs, "data-action")?.[1],
      chrome: !!attr(attrs, "data-chrome"),
      surface: attr(attrs, "data-surface")?.[1],
    };
    if (CONTROLS.has(tag)) {
      const chain = [...stack, frame];
      const owner = [...chain].reverse().find(f => f.action || f.chrome);
      const where = ([...chain].reverse().find(f => f.surface)?.surface ?? surface) as Surface;
      if (!RENDERED.includes(where)) {
        // Another surface's controls, such as a problem's fixes.
      } else if (!owner) {
        const name = attr(attrs, "aria-label")?.[1] ?? attr(attrs, "title")?.[1] ?? html.slice(m.index! + m[0].length, m.index! + m[0].length + 60).replace(/<[^>]*>/g, " ").trim();
        bare.push(`${where}: <${tag}> ${name}`);
      } else if (owner.action) {
        for (const id of owner.action.split(" ")) shown.push([where, id as ActionId]);
      }
    }
    if (!VOID.has(tag) && !attrs.trimEnd().endsWith("/")) stack.push(frame);
  }
  return { shown, bare };
}

/** Selections of several: each couple's partners, each sibship, each twin set, two people from different families. */
function selections(p: Pedigree): string[][] {
  const out: string[][] = [];
  for (const c of p.partnerships) {
    if (!c.donorConception) out.push([c.individual1, c.individual2]);
    const kids = childrenOf(p, c.id);
    if (kids.length >= 2) out.push(kids);
    for (const t of c.twins ?? []) out.push([...t.members]);
  }
  if (p.individuals.length >= 3) out.push(p.individuals.slice(0, 3).map(i => i.id));
  return out;
}

/** Every fixture, and each with its first person pinned and the descendants of its founders hidden, so those items show. */
function scenarios(): Pedigree[] {
  return FEATURE_FIXTURES.flatMap(f => {
    const p = f.data;
    const first = p.individuals[0]!.id;
    const second = p.individuals[1]?.id;
    return [p, {
      ...p,
      pinnedPositions: { [first]: { x: 0, y: 0 }, ...(second ? { [second]: { x: 10, y: 0 } } : {}) },
      individuals: p.individuals.map(i => (i.id === first ? { ...i, descendantsHidden: true } : i)),
    }];
  });
}

function survey() {
  const shown = new Map<Surface, Set<ActionId>>(RENDERED.map(s => [s, new Set()]));
  const bare = new Set<string>();
  const add = (html: string, surface: Surface) => {
    const r = controls(html, surface);
    for (const [s, id] of r.shown) shown.get(s)?.add(id);
    for (const b of r.bare) bare.add(b);
  };
  for (const p of scenarios()) {
    for (const ind of p.individuals) {
      add(render(p, <MoreMenuItems individualId={ind.id} onDone={() => {}} />, [ind.id]), "menu");
      add(render(p, <PersonForm individual={ind} />, [ind.id]), "personTab");
      add(render(p, <PersonActions individual={ind} />, [ind.id]), "pill");
    }
    for (const c of p.partnerships) add(render(p, <CoupleMenuItems partnershipId={c.id} onDone={() => {}} />, []), "coupleMenu");
    for (const ids of selections(p)) {
      add(render(p, <MoreMenuItems individualId={ids[0]!} onDone={() => {}} />, ids), "batchMenu");
      add(render(p, <SelectionPanel />, ids), "batchTab");
    }
  }
  return { shown, bare };
}

describe("the surfaces show what the inventory says (#279)", () => {
  const { shown, bare } = survey();

  it("every control says which action it performs, or that it edits nothing", () => {
    expect([...bare]).toEqual([]);
  });

  it("every action a surface shows is declared on that surface", () => {
    const undeclared = RENDERED.flatMap(s => [...shown.get(s)!].filter(id => !(ACTIONS[id].surfaces as readonly Surface[]).includes(s)).map(id => `${s}: ${id}`));
    expect(undeclared).toEqual([]);
  });

  it("every action declared on a surface is shown there", () => {
    const missing = Object.entries(ACTIONS).flatMap(([id, a]) =>
      (a.surfaces as readonly Surface[]).filter(s => RENDERED.includes(s) && !shown.get(s)!.has(id as ActionId)).map(s => `${s}: ${id}`));
    expect(missing).toEqual([]);
  });
});
