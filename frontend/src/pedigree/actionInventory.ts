/**
 * What the editor can do, as data (#243): the targets a selection is, every
 * action declared against a target kind, and four tables that make a
 * missing action visible, each cell an action or the reason there is none.
 * `__tests__/actionInventory.test.ts` fails on a cell that is neither, on an
 * add without its inverse, and on a store action nothing reaches.
 *
 * The menus, the hover pill and the Person tab (`personTab` for one person,
 * `batchTab` for several) are still written by hand
 * (the Person tab is forms; some items open a panel in the menu). This is
 * the inventory they are checked against, not a renderer: each control
 * carries its action's id (`actionAttrs`), and `__tests__/actionSurfaces.test.tsx`
 * renders every surface and fails on a declared action that is not shown, a
 * shown one that is not declared, or a control with no action (#279). A new
 * field or action goes here first, with its row in a table, and then in the
 * surfaces that show it; a new store action in `STORE_ACTIONS`.
 */
import type { Pedigree } from "@pedigree-editor/layout-engine";
import type { CoupleSlice, PersonSlice, StructureSlice } from "../store/pedigree/state";
import { coupleOfPair, personCouples } from "./partners";
import { parentCoupleOf } from "./graph";

// ── Targets ─────────────────────────────────────────────────────────────────

/** Something an action acts on. A selection is every target it is. */
export type Target =
  | { kind: "person"; id: string }
  | { kind: "couple"; partnershipId: string }
  /** Two people who are not partners. */
  | { kind: "pair"; a: string; b: string }
  /** Two or more children of one couple. */
  | { kind: "siblings"; partnershipId: string; ids: string[] }
  /** Exactly the members of one twin set: the set, whose fields are its own. */
  | { kind: "twinSet"; partnershipId: string; ids: string[] }
  /** Two or more people: the batch. */
  | { kind: "people"; ids: string[] };

export type TargetKind = Target["kind"];

/**
 * Every target a selection is, or a right-clicked couple line
 * (`partnershipId` with nothing selected). One person is `person` plus a
 * `couple` for each couple they are in; two partners are `couple` and
 * `people`; two unrelated people `pair` and `people`; two brothers
 * `siblings`, `pair` and `people`; two twins `siblings`, `twinSet`, `pair`
 * and `people`. A donor pair is not a couple.
 */
export function selectionTargets(pedigree: Pedigree, ids: string[], partnershipId?: string): Target[] {
  const known = ids.filter(id => pedigree.individuals.some(i => i.id === id));
  if (known.length === 0) {
    const p = partnershipId && pedigree.partnerships.find(x => x.id === partnershipId && !x.donorConception);
    return p ? [{ kind: "couple", partnershipId: p.id }] : [];
  }
  if (known.length === 1) {
    const id = known[0]!;
    return [
      { kind: "person", id },
      ...personCouples(pedigree, id).filter(c => !c.donorPair).map(c => ({ kind: "couple" as const, partnershipId: c.partnershipId })),
    ];
  }
  const out: Target[] = [];
  const couple = known.length === 2 ? coupleOfPair(pedigree, known) : null;
  const parents = known.map(id => parentCoupleOf(pedigree, id)?.id);
  if (parents[0] && parents.every(p => p === parents[0])) {
    out.push({ kind: "siblings", partnershipId: parents[0], ids: known });
    const set = pedigree.partnerships.find(p => p.id === parents[0])?.twins?.find(t => t.members.includes(known[0]!));
    if (set && set.members.length === known.length && known.every(id => set.members.includes(id))) {
      out.push({ kind: "twinSet", partnershipId: parents[0], ids: known });
    }
  }
  if (couple) out.push({ kind: "couple", partnershipId: couple.id });
  else if (known.length === 2) out.push({ kind: "pair", a: known[0]!, b: known[1]! });
  out.push({ kind: "people", ids: known });
  return out;
}

// ── Actions ─────────────────────────────────────────────────────────────────

/**
 * Where an action is shown. `pill` is the hover pill and the same buttons as
 * a row at the top of the Person tab (`PersonActions`: on a phone and in the
 * U-shape view); `personTab` the form for one person, `batchTab` the one
 * for several (`SelectionPanel`); `coupleMenu` the couple's items
 * (`CoupleMenuItems`), wherever they are shown: on the couple line, in each
 * partner's menu and with both selected.
 */
export type Surface = "pill" | "menu" | "personTab" | "coupleMenu" | "batchMenu" | "batchTab" | "shortcut";

export interface ActionSpec {
  target: TargetKind;
  /** The item's words, as shown. */
  label: string;
  surfaces: Surface[];
  /** Not an edit and in no table: it only selects or shows something. */
  view?: true;
  /** For an action that adds or links: the action that undoes it (an `ActionId`, checked by the tests), or why there is none. */
  inverse?: string | { reason: string };
}

/**
 * Every action, by id. Labels are what the surfaces show; the surfaces
 * render them by hand, so a label changed in one place is changed here too.
 */
export const ACTIONS = {
  // One person: relations.
  "person.addPartner": { target: "person", label: "Add partner", surfaces: ["menu", "pill"], inverse: "couple.removePartnership" },
  "person.addExistingPartner": { target: "person", label: "Add existing partner...", surfaces: ["menu"], inverse: "couple.removePartnership" },
  "person.addParents": { target: "person", label: "Add parents", surfaces: ["pill", "menu"], inverse: "person.detachFromParents" },
  "person.setParents": { target: "person", label: "Set parents...", surfaces: ["menu"], inverse: "person.detachFromParents" },
  "person.detachFromParents": { target: "person", label: "Detach from parents", surfaces: ["menu"] },
  "person.addChildren": { target: "person", label: "Add children...", surfaces: ["pill", "menu"], inverse: { reason: "A new child is removed by deleting them; Detach from parents keeps them." } },
  "person.addExistingChild": { target: "person", label: "Add existing child...", surfaces: ["menu"], inverse: "person.detachFromParents" },
  "person.addSibling": { target: "person", label: "Add sibling", surfaces: ["pill", "menu"], inverse: { reason: "A new sibling is removed by deleting them." } },
  "person.addDonor": { target: "person", label: "Add sperm donor / Add egg donor", surfaces: ["menu"], inverse: "person.removeDonor" },
  "person.addExistingDonor": { target: "person", label: "Existing sperm donor... / Existing egg donor...", surfaces: ["menu"], inverse: "person.removeDonor" },
  "person.removeDonor": { target: "person", label: "Remove donor", surfaces: ["menu"] },
  "person.addSurrogate": { target: "person", label: "Add surrogate", surfaces: ["menu"], inverse: "person.removeSurrogate" },
  "person.addExistingSurrogate": { target: "person", label: "Existing surrogate...", surfaces: ["menu"], inverse: "person.removeSurrogate" },
  "person.removeSurrogate": { target: "person", label: "Remove surrogate", surfaces: ["menu"] },
  "person.socialParents": { target: "person", label: "Social parents (Person tab)", surfaces: ["personTab"], inverse: "person.socialParents" },
  "person.carriedBy": { target: "person", label: "Carried by (Person tab)", surfaces: ["personTab"], inverse: "person.carriedBy" },
  "person.twins": { target: "person", label: "Twins: zygosity, and on the Person tab which siblings", surfaces: ["menu", "personTab"], inverse: "person.notTwin" },
  "person.twinsProven": { target: "person", label: "Zygosity proven", surfaces: ["menu", "personTab"] },
  "person.notTwin": { target: "person", label: "Not a twin", surfaces: ["menu", "personTab"] },
  "person.moveSibling": { target: "person", label: "Move left / Move right", surfaces: ["menu"] },
  // One person: what is recorded.
  "person.affected": { target: "person", label: "Mark affected", surfaces: ["menu", "personTab", "shortcut"] },
  "person.affectedUnknown": { target: "person", label: "Affected status not known", surfaces: ["menu", "personTab"] },
  "person.deceased": { target: "person", label: "Mark deceased", surfaces: ["menu", "personTab", "shortcut"] },
  "person.carrier": { target: "person", label: "Mark carrier", surfaces: ["menu", "personTab"] },
  "person.presymptomatic": { target: "person", label: "Presymptomatic carrier", surfaces: ["menu", "personTab"] },
  "person.proband": { target: "person", label: "Mark as proband", surfaces: ["menu", "personTab"] },
  "person.consultand": { target: "person", label: "Mark as consultand", surfaces: ["menu", "personTab"] },
  "person.familyHistoryUnknown": { target: "person", label: "Family history not known", surfaces: ["menu", "personTab"] },
  "person.adoption": { target: "person", label: "Adoption", surfaces: ["menu", "personTab"] },
  "person.lifeStatus": { target: "person", label: "Pregnancy / loss", surfaces: ["menu", "personTab"] },
  "person.sex": { target: "person", label: "Sex", surfaces: ["menu", "personTab"] },
  "person.condition": { target: "person", label: "Affected with / Carrier of (a condition)", surfaces: ["menu", "personTab"] },
  "person.tag": { target: "person", label: "A tag", surfaces: ["menu", "personTab"] },
  "person.name": { target: "person", label: "Name", surfaces: ["personTab"] },
  "person.dob": { target: "person", label: "Born", surfaces: ["personTab"] },
  "person.dod": { target: "person", label: "Died", surfaces: ["personTab"] },
  "person.age": { target: "person", label: "Age", surfaces: ["personTab"] },
  "person.notes": { target: "person", label: "Notes", surfaces: ["personTab"] },
  "person.evaluations": { target: "person", label: "Evaluations", surfaces: ["personTab"] },
  "person.onset": { target: "person", label: "Age of onset", surfaces: ["personTab"] },
  "person.genderIdentity": { target: "person", label: "Gender identity", surfaces: ["personTab"] },
  "person.vsc": { target: "person", label: "Variation in sex characteristics (VSC)", surfaces: ["personTab"] },
  "person.karyotype": { target: "person", label: "Karyotype", surfaces: ["personTab"] },
  "person.groupSize": { target: "person", label: "Group", surfaces: ["personTab"] },
  "person.gestationalAge": { target: "person", label: "Gestational age", surfaces: ["personTab"] },
  "person.lmp": { target: "person", label: "LMP", surfaces: ["personTab"] },
  "person.fetalSexBy": { target: "person", label: "Sex found by", surfaces: ["personTab"] },
  "person.reproductiveRole": { target: "person", label: "Donor / surrogate", surfaces: ["personTab"] },
  "person.lock": { target: "person", label: "Unlock to drag / Lock position", surfaces: ["pill"] },
  "person.unpin": { target: "person", label: "Unpin position", surfaces: ["menu"] },
  // One person: scope.
  "person.selectDescendants": { target: "person", label: "Select with descendants", surfaces: ["menu", "batchMenu"] },
  "person.selectAncestors": { target: "person", label: "Select with ancestors", surfaces: ["menu", "batchMenu"] },
  "person.relatedness": { target: "person", label: "Relatedness to...", surfaces: ["menu", "batchMenu"], view: true },
  "person.hide": { target: "person", label: "Hide person", surfaces: ["menu", "personTab"] },
  "person.hideDescendants": { target: "person", label: "Hide descendants", surfaces: ["menu"] },
  "person.delete": { target: "person", label: "Delete", surfaces: ["menu", "shortcut"] },
  "person.removeWithDescendants": { target: "person", label: "Remove with descendants", surfaces: ["menu", "shortcut"] },
  "person.removeWithAncestors": { target: "person", label: "Remove with ancestors", surfaces: ["menu", "shortcut"] },
  // A couple.
  "couple.addChildren": { target: "couple", label: "Add son / Add daughter / Add child of unknown sex", surfaces: ["coupleMenu"], inverse: { reason: "A new child is removed by deleting them." } },
  "couple.addExistingChild": { target: "couple", label: "Add existing child...", surfaces: ["coupleMenu"], inverse: "person.detachFromParents" },
  "couple.consanguineous": { target: "couple", label: "Consanguineous", surfaces: ["coupleMenu", "personTab", "batchTab"] },
  "couple.consanguinityLabel": { target: "couple", label: "Text above line...", surfaces: ["coupleMenu", "personTab", "batchTab"] },
  "couple.ended": { target: "couple", label: "Relationship ended", surfaces: ["coupleMenu", "personTab", "batchTab"] },
  "couple.childless": { target: "couple", label: "Couple without children", surfaces: ["coupleMenu", "personTab", "batchTab"] },
  "couple.childlessReason": { target: "couple", label: "Reason (Person tab)", surfaces: ["personTab", "batchTab"] },
  "couple.swapSides": { target: "couple", label: "Swap sides", surfaces: ["coupleMenu"] },
  "couple.drawBeside": { target: "couple", label: "Draw this couple beside", surfaces: ["coupleMenu"] },
  "couple.removePartnership": { target: "couple", label: "Remove partnership", surfaces: ["coupleMenu"] },
  // Two people who are not partners.
  "pair.makePartners": { target: "pair", label: "Make partners", surfaces: ["batchMenu"], inverse: "couple.removePartnership" },
  // Siblings.
  "siblings.twins": { target: "siblings", label: "Twins", surfaces: ["batchMenu", "batchTab"], inverse: "siblings.notTwins" },
  "siblings.notTwins": { target: "siblings", label: "Not twins", surfaces: ["batchMenu", "batchTab"] },
  // A twin set.
  "twinSet.proven": { target: "twinSet", label: "Zygosity proven", surfaces: ["batchMenu", "batchTab"] },
  // The batch.
  "people.affected": { target: "people", label: "Mark N affected", surfaces: ["batchMenu", "batchTab", "shortcut"] },
  "people.affectedUnknown": { target: "people", label: "Affected status not known for N", surfaces: ["batchMenu", "batchTab"] },
  "people.deceased": { target: "people", label: "Mark N deceased", surfaces: ["batchMenu", "batchTab", "shortcut"] },
  "people.carrier": { target: "people", label: "Mark N carrier / presymptomatic / clear", surfaces: ["batchMenu", "batchTab"] },
  "people.consultand": { target: "people", label: "Mark N as consultands", surfaces: ["batchMenu", "batchTab"] },
  "people.familyHistoryUnknown": { target: "people", label: "Family history not known for N", surfaces: ["batchMenu", "batchTab"] },
  "people.adoption": { target: "people", label: "Adoption of N", surfaces: ["batchMenu", "batchTab"] },
  "people.sex": { target: "people", label: "Sex of N", surfaces: ["batchMenu", "batchTab"] },
  "people.condition": { target: "people", label: "Conditions of N", surfaces: ["batchMenu", "batchTab"] },
  "people.tag": { target: "people", label: "Tags of N", surfaces: ["batchMenu", "batchTab"] },
  "people.lock": { target: "people", label: "Unlock N / Lock N", surfaces: ["batchMenu", "batchTab"] },
  "people.unpin": { target: "people", label: "Unpin N", surfaces: ["batchMenu"] },
  "people.hide": { target: "people", label: "Hide N", surfaces: ["batchMenu"] },
  "people.hideDescendants": { target: "people", label: "Hide descendants of N", surfaces: ["batchMenu"] },
  "people.setParents": { target: "people", label: "Set parents of N...", surfaces: ["batchMenu"], inverse: "people.detachFromParents" },
  "people.detachFromParents": { target: "people", label: "Detach N from parents", surfaces: ["batchMenu"] },
  "people.delete": { target: "people", label: "Delete N", surfaces: ["batchMenu", "shortcut"] },
  "people.removeWithDescendants": { target: "people", label: "Remove N with descendants", surfaces: ["batchMenu", "shortcut"] },
  "people.removeWithAncestors": { target: "people", label: "Remove N with ancestors", surfaces: ["batchMenu", "shortcut"] },
} as const satisfies Record<string, ActionSpec>;

export type ActionId = keyof typeof ACTIONS;

/** A table cell: the action that does it, or why there is none. */
export type Cell = ActionId | ActionId[] | { reason: string };

// ── Table 1: relation by verb ───────────────────────────────────────────────

export const RELATIONS = ["partner", "parents", "child", "sibling", "twin", "spermDonor", "eggDonor", "surrogate", "socialParent"] as const;
export const RELATION_VERBS = ["new", "existing", "remove"] as const;

export const RELATION_TABLE: Record<(typeof RELATIONS)[number], Record<(typeof RELATION_VERBS)[number], Cell>> = {
  partner: {
    new: "person.addPartner",
    existing: ["person.addExistingPartner", "pair.makePartners"],
    remove: "couple.removePartnership",
  },
  parents: {
    new: "person.addParents",
    existing: ["person.setParents", "people.setParents"],
    remove: ["person.detachFromParents", "people.detachFromParents"],
  },
  child: {
    new: ["person.addChildren", "couple.addChildren"],
    existing: ["person.addExistingChild", "couple.addExistingChild"],
    remove: { reason: "A child leaves its parents with Detach from parents on the child." },
  },
  sibling: {
    new: "person.addSibling",
    existing: { reason: "Making someone a sibling is giving them the same parents: Set parents... on the other person." },
    remove: { reason: "A sibling is not a link of its own: Detach from parents on either." },
  },
  twin: {
    new: { reason: "Add a sibling, then make the two twins." },
    existing: ["person.twins", "siblings.twins"],
    remove: ["person.notTwin", "siblings.notTwins"],
  },
  spermDonor: { new: "person.addDonor", existing: "person.addExistingDonor", remove: "person.removeDonor" },
  eggDonor: { new: "person.addDonor", existing: "person.addExistingDonor", remove: "person.removeDonor" },
  surrogate: { new: "person.addSurrogate", existing: ["person.addExistingSurrogate", "person.carriedBy"], remove: ["person.removeSurrogate", "person.carriedBy"] },
  socialParent: {
    new: { reason: "Social parents are picked from people on the tree: add the person, then pick them on the Person tab." },
    existing: "person.socialParents",
    remove: "person.socialParents",
  },
};

// ── Table 2: per-person field by reach ──────────────────────────────────────

/**
 * Everything recorded about one person, each saying once whether it can be
 * set for several people at once, or why not. Every `person` action that is
 * not a relation or a scope is a row here (a test checks), so a new field
 * cannot be added without that question answered.
 */
export const FIELDS = [
  "affected", "affectedUnknown", "deceased", "carrier", "presymptomatic", "proband", "consultand", "familyHistoryUnknown",
  "adoption", "lifeStatus", "sex", "condition", "tag", "lock", "pin",
  "name", "dob", "dod", "age", "notes", "evaluations", "onset", "genderIdentity", "vsc", "karyotype",
  "groupSize", "gestationalAge", "lmp", "fetalSexBy", "reproductiveRole", "siblingOrder",
] as const;

const OWN = (what: string) => ({ reason: `${what} is each person's own: set it on each.` });

export const FIELD_TABLE: Record<(typeof FIELDS)[number], { one: Cell; several: Cell }> = {
  affected: { one: "person.affected", several: "people.affected" },
  affectedUnknown: { one: "person.affectedUnknown", several: "people.affectedUnknown" },
  deceased: { one: "person.deceased", several: "people.deceased" },
  carrier: { one: "person.carrier", several: "people.carrier" },
  presymptomatic: { one: "person.presymptomatic", several: "people.carrier" },
  proband: { one: "person.proband", several: { reason: "A pedigree has one proband." } },
  consultand: { one: "person.consultand", several: "people.consultand" },
  familyHistoryUnknown: { one: "person.familyHistoryUnknown", several: "people.familyHistoryUnknown" },
  adoption: { one: "person.adoption", several: "people.adoption" },
  lifeStatus: { one: "person.lifeStatus", several: { reason: "A pregnancy or loss is one person's, with its own rules (no partner, no children): set it on each." } },
  sex: { one: "person.sex", several: "people.sex" },
  condition: { one: "person.condition", several: "people.condition" },
  tag: { one: "person.tag", several: "people.tag" },
  lock: { one: "person.lock", several: "people.lock" },
  pin: { one: "person.unpin", several: "people.unpin" },
  name: { one: "person.name", several: OWN("A name") },
  dob: { one: "person.dob", several: OWN("A date of birth") },
  dod: { one: "person.dod", several: { reason: "A date of death is each person's own; Mark N deceased sets several without one." } },
  age: { one: "person.age", several: OWN("An age") },
  notes: { one: "person.notes", several: OWN("Notes are") },
  evaluations: { one: "person.evaluations", several: OWN("A test result") },
  onset: { one: "person.onset", several: OWN("An age of onset") },
  genderIdentity: { one: "person.genderIdentity", several: OWN("Gender identity") },
  vsc: { one: "person.vsc", several: OWN("A variation in sex characteristics") },
  karyotype: { one: "person.karyotype", several: OWN("A karyotype") },
  groupSize: { one: "person.groupSize", several: { reason: "A group symbol already stands for several siblings: one symbol has one number." } },
  gestationalAge: { one: "person.gestationalAge", several: { reason: "Only a pregnancy or loss has one, and that is set on each (lifeStatus)." } },
  lmp: { one: "person.lmp", several: { reason: "Only a pregnancy has one, and that is set on each (lifeStatus)." } },
  fetalSexBy: { one: "person.fetalSexBy", several: { reason: "Only a pregnancy or loss has one, and that is set on each (lifeStatus)." } },
  reproductiveRole: { one: "person.reproductiveRole", several: { reason: "A donor or surrogate is added for one child from the more menu, and the role is that person's." } },
  siblingOrder: { one: "person.moveSibling", several: { reason: "Moving is one step past the next sibling; for several at once that has no one meaning." } },
};

/**
 * The fields several people can have that the Person tab's form for several
 * (`batchTab`, `components/panel/BatchForm.tsx`) does not show, each with its
 * reason. Every other `several` action of `FIELD_TABLE` is in the more menu
 * and on that form.
 */
export const NOT_ON_BATCH_TAB: Partial<Record<ActionId, string>> = {
  "people.unpin": "Not something recorded about a person: it puts them back where the layout draws them, an action of the more menu, as for one person.",
};

// ── Table 3: a couple's or a twin set's fields by reach ─────────────────────

/**
 * What belongs to a couple or a twin set rather than to one person, each
 * reached from one member (`member`: one partner's or one twin's menu and
 * Person tab, or the couple line) and with the whole couple or set selected
 * (`whole`: the more menu and Person tab for the selection). Every `couple`,
 * `siblings` and `twinSet` action is a cell here (a test checks), and a
 * test holds the two in step: what one member reaches on their Person tab
 * the whole selection reaches on its Person tab, and the same for the menu.
 * Couple items are one component (`CoupleMenuItems`) shown on the couple
 * line, in each partner's menu and with both selected, so `member` and
 * `whole` name the same action.
 */
export const GROUP_FIELDS = [
  "twins", "twinsProven", "notTwins",
  "consanguineous", "consanguinityLabel", "ended", "childless", "childlessReason",
  "coupleChildren", "coupleExistingChild", "swapSides", "drawBeside", "removePartnership",
] as const;

export const GROUP_TABLE: Record<(typeof GROUP_FIELDS)[number], { member: Cell; whole: Cell }> = {
  twins: { member: "person.twins", whole: "siblings.twins" },
  twinsProven: { member: "person.twinsProven", whole: "twinSet.proven" },
  notTwins: { member: "person.notTwin", whole: "siblings.notTwins" },
  consanguineous: { member: "couple.consanguineous", whole: "couple.consanguineous" },
  consanguinityLabel: { member: "couple.consanguinityLabel", whole: "couple.consanguinityLabel" },
  ended: { member: "couple.ended", whole: "couple.ended" },
  childless: { member: "couple.childless", whole: "couple.childless" },
  childlessReason: { member: "couple.childlessReason", whole: "couple.childlessReason" },
  coupleChildren: { member: "couple.addChildren", whole: "couple.addChildren" },
  coupleExistingChild: { member: "couple.addExistingChild", whole: "couple.addExistingChild" },
  swapSides: { member: "couple.swapSides", whole: "couple.swapSides" },
  drawBeside: { member: "couple.drawBeside", whole: "couple.drawBeside" },
  removePartnership: { member: "couple.removePartnership", whole: "couple.removePartnership" },
};

// ── Table 4: scope by verb ──────────────────────────────────────────────────

export const SCOPES = ["person", "withDescendants", "withAncestors"] as const;
export const SCOPE_VERBS = ["select", "hide", "remove"] as const;

export const SCOPE_TABLE: Record<(typeof SCOPE_VERBS)[number], Record<(typeof SCOPES)[number], Cell>> = {
  select: {
    person: { reason: "A click selects a person; Shift+click adds to the selection." },
    withDescendants: "person.selectDescendants",
    withAncestors: "person.selectAncestors",
  },
  hide: {
    // Everyone below goes too, so no line is broken.
    person: ["person.hide", "people.hide"],
    withDescendants: ["person.hideDescendants", "people.hideDescendants"],
    withAncestors: { reason: "A hidden branch is drawn as a marker under the person; nothing can be drawn above them for hidden ancestors." },
  },
  remove: {
    person: ["person.delete", "people.delete"],
    withDescendants: ["person.removeWithDescendants", "people.removeWithDescendants"],
    withAncestors: ["person.removeWithAncestors", "people.removeWithAncestors"],
  },
};

// ── Store actions ───────────────────────────────────────────────────────────

type EditActions = keyof StructureSlice | keyof PersonSlice | keyof CoupleSlice;

/**
 * Every edit action of the store, and the inventory action that reaches it,
 * or why it is internal. Typed over every key, so a new store action does
 * not compile until it is reached or explained.
 */
export const STORE_ACTIONS: Record<EditActions, ActionId | ActionId[] | { internal: string }> = {
  addIndividual: { internal: "The toolbar's add buttons, for a person with no relation yet." },
  addParent: "person.addParents",
  addChild: "person.addChildren",
  addChildren: "person.addChildren",
  addSibling: "person.addSibling",
  addPartner: "person.addPartner",
  linkPartner: "person.addExistingPartner",
  deleteIndividual: "person.delete",
  deleteIndividuals: "people.delete",
  removeWithDescendants: "person.removeWithDescendants",
  removeWithAncestors: "person.removeWithAncestors",
  setParents: "person.setParents",
  setParentsMany: "people.setParents",
  setSameSexChild: "couple.addExistingChild",
  detachFromParents: "person.detachFromParents",
  detachFromParentsMany: "people.detachFromParents",
  removePartnership: "couple.removePartnership",
  moveSibLeft: "person.moveSibling",
  moveSibRight: "person.moveSibling",
  addDonor: "person.addDonor",
  addSurrogate: "person.addSurrogate",
  removeDonor: "person.removeDonor",
  removeSurrogate: "person.removeSurrogate",
  updateIndividual: ["person.name", "person.dob", "person.notes", "person.genderIdentity", "person.affected"],
  setSex: "person.sex",
  setAffected: "person.affected",
  setAffectedUnknown: "person.affectedUnknown",
  setConditionStatus: "person.condition",
  setCarrier: "person.carrier",
  setPresymptomatic: "person.presymptomatic",
  setDeceased: "person.deceased",
  setAge: "person.age",
  setDateOfDeath: "person.dod",
  setLifeStatus: "person.lifeStatus",
  setGestationalAge: "person.gestationalAge",
  setLmp: "person.lmp",
  setFetalSexBy: "person.fetalSexBy",
  setKaryotype: "person.karyotype",
  setVsc: "person.vsc",
  setGroupSize: "person.groupSize",
  setEvaluations: "person.evaluations",
  setProband: "person.proband",
  setConsultand: "person.consultand",
  setFamilyHistoryUnknown: "person.familyHistoryUnknown",
  setAdopted: "person.adoption",
  setReproductiveRole: "person.reproductiveRole",
  setCarriedBy: "person.carriedBy",
  setSocialParents: "person.socialParents",
  setIndividualTag: "person.tag",
  setOnset: "person.onset",
  setAffectedMany: "people.affected",
  setAffectedUnknownMany: "people.affectedUnknown",
  setDeceasedMany: "people.deceased",
  setCarrierStatusMany: "people.carrier",
  setPresymptomaticMany: "people.carrier",
  setSexMany: "people.sex",
  setIndividualTagMany: "people.tag",
  setConditionStatusMany: "people.condition",
  setConsultandMany: "people.consultand",
  setFamilyHistoryUnknownMany: "people.familyHistoryUnknown",
  setAdoptedMany: "people.adoption",
  setTwins: ["person.twins", "siblings.twins"],
  setTwinsProven: ["person.twinsProven", "twinSet.proven"],
  removeTwin: "person.notTwin",
  removeTwins: "siblings.notTwins",
  setPartnershipChildless: "couple.childless",
  setPartnershipChildlessReason: "couple.childlessReason",
  setPartnershipConsanguineous: "couple.consanguineous",
  setPartnershipConsanguinityLabel: "couple.consanguinityLabel",
  setPartnershipEnded: "couple.ended",
  swapPartnerSides: "couple.swapSides",
  setCoupleDrawnBeside: "couple.drawBeside",
};

/**
 * The inventory actions more than one store action reaches, each with why.
 * Anything else reached twice fails a test: a new store action is a new
 * field or edit, and filing it under an action that already exists (as
 * zygosity proven once was, under "Twins") skips asking where else it
 * belongs.
 */
export const SHARED_REACH: Partial<Record<ActionId, string>> = {
  "person.addChildren": "One child or several: one action with a count.",
  "person.moveSibling": "Left and right are one action, a step each way.",
  "person.affected": "With conditions defined the plain Affected box sets the flag alone (updateIndividual); A and the menus use setAffected.",
  "people.carrier": "One carrier status for several: carrier and presymptomatic are its choices.",
};

/** The actions a store action is reached by. */
export function storeReach(reach: ActionId | ActionId[] | { internal: string }): ActionId[] {
  return typeof reach === "string" ? [reach] : Array.isArray(reach) ? reach : [];
}

/**
 * What a control does: an action of the inventory, or "chrome" for one that
 * edits nothing (it folds a section, opens a menu or dialog, or clears the
 * selection). A control that does two (a select whose empty choice is the
 * inverse) names both. `MenuItem`, `CheckboxRow` and `OptionSelect` require one, so a
 * new control cannot be added without saying which action it is; any other
 * control, or the element round a group of them, spreads `actionAttrs`. The
 * surface test (`__tests__/actionSurfaces.test.tsx`) reads the attribute.
 */
export type ControlAction = ActionId | readonly ActionId[] | "chrome";

/** The attribute a `ControlAction` is written as: several actions (a select whose empty choice is the inverse) space-separated. */
export function actionAttrs(action: ControlAction | undefined): { "data-action"?: string; "data-chrome"?: "" } {
  return action === undefined ? {} : action === "chrome" ? { "data-chrome": "" } : { "data-action": typeof action === "string" ? action : action.join(" ") };
}

/** The actions a cell names. */
export function cellActions(cell: Cell): ActionId[] {
  return typeof cell === "string" ? [cell] : Array.isArray(cell) ? cell : [];
}

// ── Availability ────────────────────────────────────────────────────────────

/**
 * Why "Move left" or "Move right" does nothing for this person (#243, row
 * 15), or null when it moves them.
 */
export function moveSiblingProblem(pedigree: Pedigree, id: string, direction: -1 | 1): string | null {
  const p = parentCoupleOf(pedigree, id);
  if (!p) return "No parents drawn: sibling order is among the children of one couple";
  const order = (pedigree.parentOf[p.id] ?? [])
    .map(c => pedigree.individuals.find(i => i.id === c))
    .filter((i): i is NonNullable<typeof i> => !!i)
    .sort((a, b) => a.sibOrder - b.sibOrder)
    .map(i => i.id);
  if (order.length < 2) return "An only child: there is no sibling to swap with";
  const at = order.indexOf(id);
  if (direction < 0 && at === 0) return "Already the first of the siblings";
  if (direction > 0 && at === order.length - 1) return "Already the last of the siblings";
  return null;
}
