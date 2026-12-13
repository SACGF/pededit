import { useEqualSelector, useNodesStore } from "@xyflow/react";
import type { Node } from "@xyflow/react";
import type { RFNodeData } from "../sceneToFlow";

type LiveNode = Node<RFNodeData>;

const sameNodes = (a: (LiveNode | undefined)[], b: (LiveNode | undefined)[]) =>
  a.length === b.length && a.every((n, i) => n === b[i]);

/**
 * The canvas nodes with these ids as they are now (so a line follows a
 * drag), looked up by id. An edge re-renders only when one of its own nodes
 * changes: `useNodes` would re-render every line on any change to any node,
 * and search the whole list for each end.
 */
export function useLiveNodes(ids: readonly string[]): (id: string) => LiveNode | undefined {
  const nodes = useNodesStore(useEqualSelector(
    s => ids.map(id => s.nodeLookup.get(id)?.internals.userNode as LiveNode | undefined),
    sameNodes,
  ));
  return id => {
    const k = ids.indexOf(id);
    return k < 0 ? undefined : nodes[k];
  };
}
