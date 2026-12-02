import type { Edge, EdgeProps } from "@xyflow/react";
import type { SibshipEdgeData, RFNodeData } from "../sceneToFlow";
import { SibshipLines } from "../chart/SibshipLines";
import { useLiveNodes } from "./liveNodes";

export type SibshipEdgeType = Edge<SibshipEdgeData, "sibshipEdge">;

/** The lines from a couple to their children, at the live node positions so they follow a drag. */
export function SibshipEdge({ data }: EdgeProps<SibshipEdgeType>) {
  const nodeOf = useLiveNodes(data ? [data.leftParentId, data.rightParentId, ...data.childIds, ...(data.hopDrop ? [data.hopDrop.parentId] : [])] : []);
  if (!data) return null;
  return (
    <SibshipLines data={data} nodeAt={id => {
      const n = nodeOf(id);
      return n && { position: n.position, ...(n.data as RFNodeData | undefined) };
    }} />
  );
}
