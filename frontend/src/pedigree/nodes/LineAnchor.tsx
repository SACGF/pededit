import { Handle, Position } from "@xyflow/react";

const HIDDEN = { opacity: 0 };

/**
 * The one invisible handle of a node. React Flow draws an edge only between
 * handles, but the lines here work out their own ends from the positions of
 * the symbols, so where the handle sits means nothing. One is enough for
 * every line at both ends: no edge names a handle, and the canvas sets the
 * loose connection mode, where a source handle also serves as a target.
 * Each further handle is one more subscriber to React Flow's store and one
 * more element to measure, for every person.
 */
export function LineAnchor() {
  return <Handle type="source" position={Position.Top} style={HIDDEN} />;
}
