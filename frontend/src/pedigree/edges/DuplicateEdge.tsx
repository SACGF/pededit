import type { Edge, EdgeProps } from "@xyflow/react";
import type { DuplicateEdgeData } from "../sceneToFlow";
import { DuplicateArc } from "../chart/DuplicateArc";
import { useLiveNodes } from "./liveNodes";

export type DuplicateEdgeType = Edge<DuplicateEdgeData, "duplicateEdge">;

/** Dashed arc between two copies of the same person, at the live node positions. */
export function DuplicateEdge({ source, target, data }: EdgeProps<DuplicateEdgeType>) {
  const nodeOf = useLiveNodes([source, target]);
  const a = nodeOf(source)?.position;
  const b = nodeOf(target)?.position;
  if (!a || !b || !data) return null;
  return <DuplicateArc a={a} b={b} data={data} />;
}
