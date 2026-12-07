import type { Node, Edge } from "@xyflow/react";
import { NODE_SIZE } from "./constants";
import type { AssistedLineData, CoupleLineData, DuplicateArcData, Scene, ScenePerson, SibshipData } from "./scene";

/**
 * The canvas's view of a scene: React Flow nodes and edges. React Flow
 * draws, drags and selects them; what they draw is the scene's.
 */

/** What a canvas node carries: the person as the scene has them, less what React Flow holds itself. */
export type RFNodeData = Omit<ScenePerson, "id" | "position" | "draggable">;
export type CoupleEdgeData = CoupleLineData;
export type SibshipEdgeData = SibshipData;
export type AssistedEdgeData = AssistedLineData;
export type DuplicateEdgeData = DuplicateArcData;

export interface FlowData {
  nodes: Node<RFNodeData>[];
  coupleEdges: Edge<CoupleEdgeData>[];
  sibshipEdges: Edge<SibshipEdgeData>[];
  duplicateEdges: Edge<DuplicateEdgeData>[];
  assistedEdges: Edge<AssistedEdgeData>[];
  /** Every edge, in the order drawn: the dashed arcs under the lines. */
  edges: Edge[];
}

/** React Flow nodes (positions are centres: the canvas sets `nodeOrigin` to [0.5, 0.5]) and edges for a scene. */
export function sceneToFlow(scene: Scene): FlowData {
  return withEdges({
    nodes: scene.people.map(({ id, position, draggable, ...data }) => ({
      id,
      type: data.branch ? "collapsedBranch" : "pedigreeSymbol",
      position,
      draggable,
      // Not selectable or draggable, so React Flow would turn its pointer
      // events off; the group symbol is clicked to show the branch again.
      ...(data.branch ? { selectable: false, style: { pointerEvents: "all" as const } } : {}),
      width: NODE_SIZE,
      height: NODE_SIZE,
      data,
    })),
    coupleEdges: scene.couples.map(({ double, ...e }) => ({ ...e, type: double ? "consanguineousEdge" : "coupleEdge" })),
    sibshipEdges: scene.sibships.map(e => ({ ...e, type: "sibshipEdge" })),
    duplicateEdges: scene.duplicates.map(e => ({ ...e, type: "duplicateEdge" })),
    assistedEdges: scene.assisted.map(e => ({ ...e, type: "assistedEdge" })),
  });
}

function withEdges(flow: Omit<FlowData, "edges">): FlowData {
  return { ...flow, edges: [...flow.duplicateEdges, ...flow.coupleEdges, ...flow.sibshipEdges, ...flow.assistedEdges] };
}

/** `prev` when it holds the same objects as `next` in the same order, so a list nothing changed in stays the same array. */
function sameArray<T>(prev: T[], next: T[]): T[] {
  return prev.length === next.length && prev.every((item, i) => item === next[i]) ? prev : next;
}

/** Equal as data: the same primitives, arrays and plain objects all the way down. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/**
 * `next`, with each node or edge that is equal as data to the one of the same
 * id in `prev` replaced by that earlier object. Every edit builds the scene
 * again, but most edits change one person: React Flow and the node and edge
 * components skip what is the same object, so only what changed is drawn
 * again.
 */
export function reuseUnchanged<T extends { id: string }>(prev: readonly T[] | undefined, next: T[]): T[] {
  if (!prev || prev.length === 0) return next;
  const byId = new Map(prev.map(item => [item.id, item]));
  return next.map(item => {
    const old = byId.get(item.id);
    return old && sameData(old, item) ? old : item;
  });
}

/**
 * `sceneToFlow(scene)`, keeping the objects of `prev` that did not change
 * (`reuseUnchanged`). A node that only moved keeps its `data` object, so the
 * symbol it draws is not drawn again (`PedigreeSymbolNode` is memoised on it).
 * `nodes` and `edges` are the arrays of `prev` when nothing in them changed.
 */
export function sceneToFlowReusing(scene: Scene, prev: FlowData | undefined): FlowData {
  const next = sceneToFlow(scene);
  if (!prev) return next;
  const prevNodes = new Map(prev.nodes.map(n => [n.id, n]));
  const nodes = reuseUnchanged(prev.nodes, next.nodes).map(n => {
    const old = prevNodes.get(n.id);
    return old && old !== n && old.data !== n.data && sameData(old.data, n.data) ? { ...n, data: old.data } : n;
  });
  const flow = withEdges({
    nodes: sameArray(prev.nodes, nodes),
    coupleEdges: reuseUnchanged(prev.coupleEdges, next.coupleEdges),
    sibshipEdges: reuseUnchanged(prev.sibshipEdges, next.sibshipEdges),
    duplicateEdges: reuseUnchanged(prev.duplicateEdges, next.duplicateEdges),
    assistedEdges: reuseUnchanged(prev.assistedEdges, next.assistedEdges),
  });
  return { ...flow, edges: sameArray(prev.edges, flow.edges) };
}

/**
 * The nodes to hand React Flow after a new scene (`computed`), given the
 * nodes it holds now (`held`) and who is to be selected. An unchanged node
 * must reach it as the object it already holds, or it is drawn and measured
 * again, and the measuring copies it once more. That is React Flow's own
 * copy (`applyNodeChanges` adds `measured`), kept while every field the
 * scene set but its position is the same object, given the scene's
 * position and the selection; otherwise the scene's node, with the
 * selection. When that leaves every node as it is held, the result is
 * `held` itself, so React Flow is handed nothing new.
 */
export function nodesToHold<N extends Node>(held: N[], computed: readonly N[], isSelected: (node: N) => boolean): N[] {
  const byId = new Map(held.map(n => [n.id, n]));
  return sameArray(held, computed.map(n => {
    const selected = isSelected(n);
    const old = byId.get(n.id);
    if (old && sameSceneFields(old, n)) {
      if (!!old.selected === selected && old.position === n.position) return old;
      // Moved or (un)selected, but the same size: its measurements still
      // hold, so React Flow keeps them rather than measuring it again.
      return { ...old, position: n.position, selected };
    }
    return !!n.selected === selected ? n : { ...n, selected };
  }));
}

/** Whether `held` has every field of `node` but `selected` and `position` as the same object; fields React Flow added are not compared. */
function sameSceneFields(held: Node, node: Node): boolean {
  for (const key of Object.keys(node) as (keyof Node)[]) {
    if (key !== "selected" && key !== "position" && held[key] !== node[key]) return false;
  }
  return true;
}
