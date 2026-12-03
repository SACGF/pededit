import { memo, useRef, useState } from "react";
import { Handle, Position, useNodeId } from "@xyflow/react";
import type { NodeProps, Node } from "@xyflow/react";
import type { RFNodeData } from "../sceneToFlow";
import { NODE_SIZE } from "../constants";
import { PersonSymbol } from "../chart/PersonSymbol";
import { HoverPill } from "./HoverPill";
import { isSmallScreen } from "../../hooks/useSmallScreen";
import { isLabelCut } from "../labels";
import { textUnder } from "../labelBlock";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { isPhantomId } from "../../io/ped/converter";
import { worstSeverity } from "../validation";
import { problemsOf } from "../../components/problemList";
import { ProblemIcon } from "../../components/ProblemsMenu";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Characters of a UUID the dev-only id shows. */
const DEV_ID_UUID_CHARS = 6;
/** Longest dev-only id that fits a slot at its font size; a longer one is cut to this, ellipsis included. */
const DEV_ID_MAX_CHARS = 12;
/** Gap (px) between the last line of text under the symbol and the dev-only id. */
const DEV_ID_GAP = 4;
/** How long (ms) the hover pill stays after the mouse leaves the symbol or the pill. */
const PILL_HIDE_DELAY_MS = 150;
/** How far (px) outside the symbol's box the outline of a highlighted problem is drawn. */
const PROBLEM_HIGHLIGHT_OFFSET = 6;
/** Diameter (px) of the pin dot, and how far it hangs over the symbol's top right corner. */
const PIN_DOT_SIZE = 7;
const PIN_DOT_OVERHANG = 3;
/** Size (px) of the problem marker, and how far it hangs over the symbol's top left corner. */
const PROBLEM_MARKER_SIZE = 10;
const PROBLEM_MARKER_OVERHANG = 7;

/** Dev-only id under the symbol: UUIDs to their first characters, long file ids cut to the slot width. */
function shortDevId(id: string): string {
  if (UUID_RE.test(id)) return id.slice(0, DEV_ID_UUID_CHARS);
  return id.length > DEV_ID_MAX_CHARS ? id.slice(0, DEV_ID_MAX_CHARS - 1) + "\u2026" : id;
}

export type PedigreeSymbolNodeType = Node<RFNodeData, "pedigreeSymbol">;

/**
 * Drawn again only when its data or its selection changes. React Flow
 * renders a node component again whenever the node moves, and a change of
 * structure moves most people without changing what they draw: the canvas
 * keeps their `data` object (`sceneToFlowReusing`), so they are skipped. Store
 * values it reads come through its own selectors, which still redraw it.
 */
export const PedigreeSymbolNode = memo(PedigreeSymbol,
  (a: NodeProps<PedigreeSymbolNodeType>, b: NodeProps<PedigreeSymbolNodeType>) => a.data === b.data && a.selected === b.selected);

function PedigreeSymbol({ data, selected }: NodeProps<PedigreeSymbolNodeType>) {
  // What to draw is decided once, in the layout: the glyph. This
  // component draws it and adds what only the editor shows (selection, the
  // pin dot, the problem marker, the dev id, the hover pill).
  const { individual, glyph, isPinned } = data;
  const { nameLines } = glyph;
  const nodeId = useNodeId()!;
  const [isPillVisible, setIsPillVisible] = useState(false);
  const [isNameHovered, setIsNameHovered] = useState(false);
  const hideTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Each read from the store is a selector giving this person's own answer,
  // so a change elsewhere in the store redraws only the people whose
  // answer changed, not every symbol (#197).
  const id = individual.id;
  const setSelectedId = usePedigreeStore(s => s.setSelectedId);
  const toggleSelected = usePedigreeStore(s => s.toggleSelected);
  const pickIndividual = usePedigreeStore(s => s.pickIndividual);
  const isPicking = usePedigreeStore(s => s.picking !== null);
  // On-canvas picking: a click picks instead of selecting; picked people are outlined.
  const isPicked = usePedigreeStore(s => s.picking?.kind === "parents" && s.picking.picked.includes(id));
  const isPickTarget = usePedigreeStore(s => {
    const p = s.picking;
    return (p?.kind === "parents" && p.childId === id)
      || ((p?.kind === "partner" || p?.kind === "relatedness") && p.individualId === id);
  });
  // Hovering a problem in the toolbar's list outlines its person.
  const isProblemHighlight = usePedigreeStore(s => s.problemHighlightId === id);
  // Editor warnings, memoised per pedigree so every node shares one
  // pass. The only thing here that reads the pedigree: it is an editor mark.
  // Selected as strings, which compare equal when nothing changed for this
  // person even though every edit makes a new list.
  const problemSeverity = usePedigreeStore(s => worstSeverity(problemsOf(s.pedigree).byIndividual.get(id) ?? []));
  const problemTitle = usePedigreeStore(s => (problemsOf(s.pedigree).byIndividual.get(id) ?? []).map(p => p.message).join("\n"));
  // React Flow's flag, which PedigreeCanvas mirrors from the store's
  // selection and which also shows a rubber band as it is drawn.
  const isSelected = !!selected;
  // Touch: there is no hover, so a tap on the symbol opens the pill
  // and it stays for as long as the person is selected. The mouse events a
  // browser makes up after a tap differ between browsers and cannot be
  // relied on to open it or to close it. On a small screen a tap opens
  // the Person tab's sheet, which has the pill's buttons
  // (`components/PersonActions.tsx`), so no pill is shown by touch there.
  const [isTouchPill, setIsTouchPill] = useState(false);
  // Whether the press now on the symbol is a finger.
  const touchDown = useRef(false);
  // Closed when the person stops being selected. Only on that change: the
  // tap that opens it selects through the store, and React Flow's flag
  // follows a render later.
  const [wasSelected, setWasSelected] = useState(isSelected);
  if (wasSelected !== isSelected) {
    setWasSelected(isSelected);
    if (!isSelected) setIsTouchPill(false);
  }
  const nameCut = isLabelCut(nameLines, glyph.name);
  // Under the symbol, top to bottom: "SB" / "ECT" caption, tag annotation row,
  // name, then the detail lines in NSGC order (age, onset, pedigree number),
  // placed as the export places them.
  const textAt = textUnder(glyph, nameLines);
  const lastBaseline = Math.max(NODE_SIZE / 2 - 2, ...textAt.nameY, ...textAt.detailY);
  const pillShown = (isPillVisible || (isTouchPill && isSelected)) && !isPicking;
  const nameOnly = isNameHovered && nameCut;

  function scheduleHide() {
    hideTimeout.current = setTimeout(() => {
      setIsPillVisible(false);
    }, PILL_HIDE_DELAY_MS);
  }

  function cancelHide() {
    if (hideTimeout.current) {
      clearTimeout(hideTimeout.current);
      hideTimeout.current = null;
    }
  }

  function handleMouseEnter(e?: React.MouseEvent) {
    // Over a cut name label only the full name shows: the pill would
    // open under the cursor, where a click meant for the name hits a button.
    if (e && (e.target as Element).closest?.("[data-name-label]")) return;
    // The mouse events a browser makes up after a tap.
    if (touchDown.current && isSmallScreen()) return;
    cancelHide();
    setIsPillVisible(true);
  }

  function handleMouseLeave() {
    scheduleHide();
  }

  return (
    <div
      data-individual-id={individual.id}
      style={{
        width: NODE_SIZE,
        height: NODE_SIZE,
        position: "relative",
        boxShadow: isPicked ? "0 0 0 3px #2563eb" : isPickTarget ? "0 0 0 2px #9ca3af" : isSelected ? "0 0 0 2px #ef4444" : undefined,
        cursor: isPicking ? "crosshair" : undefined,
        outline: isProblemHighlight ? "2px dashed black" : undefined,
        outlineOffset: isProblemHighlight ? PROBLEM_HIGHLIGHT_OFFSET : undefined,
      }}
      data-picked={isPicked ? "true" : undefined}
      data-problem-highlight={isProblemHighlight ? "true" : undefined}
      onMouseEnter={handleMouseEnter}
      onMouseMove={e => { if (!isPillVisible || hideTimeout.current) handleMouseEnter(e); }}
      onMouseLeave={handleMouseLeave}
      onPointerDown={e => {
        // Pressing on an unselected person selects them alone first, so a
        // drag moves just them; pressing on a selected one keeps the group
        // for a group drag. Only for the symbol itself: the hover pill
        // and more menu are portals whose events bubble here too.
        // A finger selects on the click instead: a touch that starts on a
        // person is as often the start of a pan or a pinch, and the browser
        // sends a click only for a tap.
        touchDown.current = e.pointerType === "touch";
        if (touchDown.current || isPicking || selected || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
        if (e.currentTarget.contains(e.target as Element)) setSelectedId(individual.id);
      }}
      onClick={e => {
        if (pickIndividual(individual.id)) return;
        const onSymbol = e.currentTarget.contains(e.target as Element);
        if (onSymbol && touchDown.current && !isSmallScreen()) setIsTouchPill(true);
        if (onSymbol && (e.shiftKey || e.ctrlKey || e.metaKey)) toggleSelected(individual.id);
        // A click in this person's hover pill keeps a selection they are in.
        else if (onSymbol || !selected) setSelectedId(individual.id);
      }}
    >

      {/* Main pedigree symbol */}
      <svg
        width={NODE_SIZE}
        height={NODE_SIZE}
        viewBox={`0 0 ${NODE_SIZE} ${NODE_SIZE}`}
        overflow="visible"
      >
        {/* A cut name takes the mouse: hovering it shows the full name,
            clicking it selects. */}
        <PersonSymbol glyph={glyph} clipId={`symbol-clip-${nodeId}`} nameLines={nameLines} nameCut={nameCut} onNameHover={setIsNameHovered} />
      </svg>

      {/* Dev-mode ID label, so a screenshot of the canvas names each node for bug
          reports. Generated ids are UUIDs, which are wider than a slot and
          overlap their neighbours, so those show only their first
          characters (data-individual-id has the full id). Not for the invented
          partners of single parents in a PED import: their IDs are internal. */}
      {import.meta.env.DEV && !isPhantomId(individual.id) && (
        <div
          style={{
            position: "absolute",
            top: NODE_SIZE / 2 + lastBaseline + DEV_ID_GAP,
            left: "50%",
            transform: "translateX(-50%)",
            whiteSpace: "nowrap",
            fontSize: 8,
            fontFamily: "monospace",
            lineHeight: 1.2,
            color: "#888",
            pointerEvents: "none",
            ...(glyph.labelsBacked ? { background: "#fff", padding: "0 2px" } : {}),
          }}
        >
          {shortDevId(individual.id)}
        </div>
      )}

      {/* Pin indicator — small grey dot in top-right corner */}
      {isPinned && (
        <div
          style={{
            position: "absolute",
            top: -PIN_DOT_OVERHANG,
            right: -PIN_DOT_OVERHANG,
            width: PIN_DOT_SIZE,
            height: PIN_DOT_SIZE,
            borderRadius: "50%",
            background: "#9ca3af",
            border: "1.5px solid white",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Editor warning marker: top left, canvas only (not the minimap or exports). */}
      {problemSeverity && (
        <div
          data-problem-marker={problemSeverity}
          title={problemTitle}
          style={{ position: "absolute", top: -PROBLEM_MARKER_OVERHANG, left: -PROBLEM_MARKER_OVERHANG, width: PROBLEM_MARKER_SIZE, height: PROBLEM_MARKER_SIZE, lineHeight: 0 }}
        >
          <ProblemIcon severity={problemSeverity} size={PROBLEM_MARKER_SIZE} />
        </div>
      )}

      {/* React Flow edge handles — invisible */}
      <Handle type="source" position={Position.Right}  id="couple-out"  style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left}   id="couple-in"   style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Bottom} id="sibship-out" style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Top}    id="sibship-in"  style={{ opacity: 0 }} />

      {/* Hover pill, drawn by NodeToolbar outside the node's clip. Mounted
          only while it shows: a NodeToolbar subscribes to React Flow's store
          and counts the selected nodes on every change of it, so one for
          every person would make each pan, zoom and drag step quadratic in
          the size of the pedigree. */}
      {(pillShown || nameOnly) && (
        <HoverPill
          nodeId={nodeId}
          individualId={individual.id}
          isVisible={pillShown}
          name={individual.name}
          nameOnly={nameOnly}
          onPillEnter={cancelHide}
          onPillLeave={scheduleHide}
          onMenuClose={scheduleHide}
        />
      )}
    </div>
  );
}
