import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_SNAP_GRID_SIZE, usePedigreeFields } from "../store/usePedigreeStore";
import { useAppStore } from "../store/useAppStore";
import type { NotationEdition, NotesLength, SiblingOrderMode, SymbolsShowMode, TagFillMode } from "@pedigree-editor/layout-engine";
import { TAG_FILL_MODE_OPTIONS, tagFillMode } from "../pedigree/tagFills";
import { nameLabelMode, showsNotes } from "../pedigree/labels";
import { symbolsShowMode } from "../pedigree/gender";
import { NOTATION_OPTIONS, notationOf } from "../pedigree/notation";
import { SettingSelect, SettingToggle } from "./SettingControls";
import { KEY_POSITION_LABELS, KEY_POSITIONS_READING_ORDER, type KeyPositionSetting } from "../utils/keyPositionSetting";
import { browserDateOrder, DATE_ORDER_LABELS, writeDateOrderSetting, type DateOrder, type DateOrderSetting } from "../utils/dateOrder";
import { useDateOrderSetting } from "../utils/useDateOrder";

const NOTES_LENGTH_OPTIONS: { value: NotesLength; label: string }[] = [
  { value: "full", label: "Full text" },
  { value: "twoLines", label: "Up to two lines" },
];

const KEY_POSITION_OPTIONS: { value: KeyPositionSetting; label: string }[] = [
  { value: "auto", label: "Auto (where there is most room)" },
  ...KEY_POSITIONS_READING_ORDER.map(p => ({ value: p, label: KEY_POSITION_LABELS[p] })),
];

const DATE_ORDERS: DateOrder[] = ["dmy", "mdy", "ymd"];

const SYMBOLS_SHOW_OPTIONS: { value: SymbolsShowMode; label: string }[] = [
  { value: "gender", label: "Gender identity where recorded" },
  { value: "sex", label: "Biological sex" },
];

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  showMinimap: boolean;
  onToggleMinimap: (v: boolean) => void;
  compact: boolean;
  onToggleCompact: (v: boolean) => void;
  keyPosition: KeyPositionSetting;
  onKeyPosition: (v: KeyPositionSetting) => void;
}

export function SettingsPanel({ open, onClose, showMinimap, onToggleMinimap, compact, onToggleCompact, keyPosition, onKeyPosition }: SettingsPanelProps) {
  const { pedigree, updateSiblingOrderSettings, updateCanvasSettings, uShapeView } = usePedigreeFields("pedigree", "updateSiblingOrderSettings", "updateCanvasSettings", "uShapeView");
  const dateOrder = useDateOrderSetting();
  const { mode, affectedFirst } = pedigree.siblingOrder;
  const canvasSettings = pedigree.canvasSettings ?? { nodesMoveable: false, snapToGrid: false, snapGridSize: DEFAULT_SNAP_GRID_SIZE };
  const { activePedigreeId, activeOwner, pedigrees, deletePedigree, device, deleteDevicePedigree } = useAppStore();
  const navigate = useNavigate();
  const [deleteExpanded, setDeleteExpanded] = useState(false);

  async function handleDeletePedigree() {
    if (device) {
      await deleteDevicePedigree(device.id);
      setDeleteExpanded(false);
      onClose();
      navigate("/");
      return;
    }
    if (!activePedigreeId) return;
    const remaining = pedigrees.filter(p => p.id !== activePedigreeId);
    await deletePedigree(activePedigreeId);
    setDeleteExpanded(false);
    onClose();
    if (remaining.length > 0) {
      navigate(`/p/${remaining[0].id}`);
    } else {
      navigate("/");
    }
  }

  const truncateNames = nameLabelMode(pedigree) === "truncate";

  const modes: { value: SiblingOrderMode; label: string; description: string }[] = [
    {
      value: "insertion",
      label: "Insertion order",
      description: "The order they were added",
    },
    {
      value: "manual",
      label: "Manual",
      description: "Set with move left / move right",
    },
    {
      value: "birthDate",
      label: "By birth date",
      description: "Oldest on the left",
    },
  ];

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) { setDeleteExpanded(false); onClose(); } }}>
      <DialogContent className="max-w-sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="text-sm font-medium">Pedigree settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {uShapeView && (
            <p className="text-xs text-gray-600 border border-gray-300 px-2 py-1.5" data-testid="settings-u-shape-note">
              U-shape view is on: the minimap, compact layout, name truncation and Layout
              settings change the standard chart only.
            </p>
          )}
          <div>
            <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
              Display
            </div>
            <SettingToggle
              label="Show minimap"
              checked={showMinimap}
              onChange={onToggleMinimap}
            />
            <SettingToggle
              className="mt-2"
              label="Compact layout"
              description="Tighter spacing, so a large pedigree fits on screen"
              checked={compact}
              onChange={onToggleCompact}
            />
            <SettingSelect<KeyPositionSetting>
              name="keyPosition"
              label="Key position in exports"
              value={keyPosition}
              options={KEY_POSITION_OPTIONS}
              onChange={onKeyPosition}
              description="Kept in this browser"
            />
            <SettingSelect<DateOrderSetting>
              name="dateOrder"
              label="Dates"
              value={dateOrder}
              options={[
                { value: "auto", label: `Browser's region (${DATE_ORDER_LABELS[browserDateOrder()]})` },
                ...DATE_ORDERS.map(o => ({ value: o, label: DATE_ORDER_LABELS[o] })),
              ]}
              onChange={writeDateOrderSetting}
              description="Wherever dates are typed or shown, exports too. Data files keep YYYY-MM-DD. Kept in this browser"
            />
            <SettingToggle
              className="mt-2"
              name="truncateNames"
              label="Truncate long names"
              description="One line instead of two. Exports still wrap."
              checked={truncateNames}
              onChange={on => updateCanvasSettings({ nameLabels: on ? "truncate" : "wrap" })}
            />
            <SettingToggle
              className="mt-2"
              name="showNumbers"
              label="Show pedigree numbers"
              description="Generation and position (II-3) under each symbol"
              checked={pedigree.canvasSettings?.showNumbers === true}
              onChange={on => updateCanvasSettings({ showNumbers: on })}
            />
            <SettingToggle
              className="mt-2"
              name="showLivingAges"
              label="Show ages of living people"
              description={<>In place of the year of birth. "~66y" when only a year or month of birth is known. Counted to the date in clinical details, or to today</>}
              checked={pedigree.canvasSettings?.showLivingAges === true}
              onChange={on => updateCanvasSettings({ showLivingAges: on })}
            />
            <SettingToggle
              className="mt-2"
              name="relationshipLabels"
              label="Name consanguineous relationships"
              description={<>Such as "first cousins", above the double line</>}
              checked={pedigree.canvasSettings?.relationshipLabels === true}
              onChange={on => updateCanvasSettings({ relationshipLabels: on })}
            />
            <SettingToggle
              className="mt-2"
              name="showCoefficients"
              label="Show kinship and inbreeding coefficients"
              description={<>"F = 1/16" under a person, "φ = 1/16" above a related couple</>}
              checked={pedigree.canvasSettings?.showCoefficients === true}
              onChange={on => updateCanvasSettings({ showCoefficients: on })}
            />
            <SettingToggle
              className="mt-2"
              name="showNotes"
              label="Show notes on the chart"
              description="In exports too: check for private detail before sharing"
              checked={showsNotes(pedigree)}
              onChange={on => updateCanvasSettings({ showNotes: on })}
            />
            {showsNotes(pedigree) && (
              <SettingSelect<NotesLength>
                name="notesLength"
                label="Notes"
                value={pedigree.canvasSettings?.notesLength ?? "full"}
                options={NOTES_LENGTH_OPTIONS}
                onChange={notesLength => updateCanvasSettings({ notesLength })}
              />
            )}
            <SettingSelect<SymbolsShowMode>
              name="symbolsShow"
              label="Symbols show"
              value={symbolsShowMode(pedigree)}
              options={SYMBOLS_SHOW_OPTIONS}
              onChange={symbolsShow => updateCanvasSettings({ symbolsShow })}
              description="Layout, kinship and PED export always use biological sex"
            />
            <SettingSelect<NotationEdition>
              name="notation"
              label="Notation"
              value={notationOf(pedigree)}
              options={NOTATION_OPTIONS}
              onChange={notation => updateCanvasSettings({ notation })}
              description={<>2022 writes a test result as "BRCA1 +", 2008 as "E+ (BRCA1)"</>}
            />
            <SettingSelect<TagFillMode>
              name="tagFills"
              label="Conditions and tags drawn in"
              value={tagFillMode(pedigree)}
              options={TAG_FILL_MODE_OPTIONS}
              onChange={tagFills => updateCanvasSettings({ tagFills })}
              description="Black and white gives each condition a pattern, for print"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
              Layout
            </div>
            <div className="space-y-2">
              <SettingToggle
                label="Nodes moveable by default"
                description="Drag any node without unlocking it"
                checked={canvasSettings.nodesMoveable}
                onChange={nodesMoveable => updateCanvasSettings({ nodesMoveable })}
              />

              <SettingToggle
                label="Snap to grid"
                description="Also snaps nodes you have already moved"
                checked={canvasSettings.snapToGrid}
                onChange={snapToGrid => updateCanvasSettings({ snapToGrid })}
              />

              {canvasSettings.snapToGrid && (
                <label className="flex items-center gap-2 ml-6">
                  <span className="text-xs text-gray-500">Grid size</span>
                  <GridSizeInput
                    value={canvasSettings.snapGridSize}
                    onCommit={v => updateCanvasSettings({ snapGridSize: v })}
                  />
                  <span className="text-xs text-gray-400">px</span>
                </label>
              )}

              <SettingToggle
                name="minimiseWidth"
                label="Minimise width"
                description="Turn off to let the chart grow up to two symbols wider, so children sit more directly under their parents"
                checked={canvasSettings.layoutWidth !== "relaxed"}
                onChange={on => updateCanvasSettings({ layoutWidth: on ? "minimal" : "relaxed" })}
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
              Sibling order
            </div>

            <div className="space-y-2">
              {modes.map(m => (
                <label key={m.value} className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="siblingOrderMode"
                    value={m.value}
                    checked={mode === m.value}
                    onChange={() => updateSiblingOrderSettings({ mode: m.value })}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="text-sm">{m.label}</div>
                    <div className="text-xs text-gray-400">{m.description}</div>
                  </div>
                </label>
              ))}
            </div>

            <SettingToggle
              className="mt-3"
              label="Affected first"
              description="Affected siblings on the left"
              checked={affectedFirst}
              onChange={on => updateSiblingOrderSettings({ affectedFirst: on })}
            />
          </div>
          {(activePedigreeId || device) && (
            <div className="border-t pt-4">
              <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                Danger zone
              </div>
              {!device && activeOwner === "other" ? (
                // The server refuses it: a link holder cannot take it out of its owner's account (#285).
                <p className="text-xs text-gray-500" data-testid="delete-not-yours">
                  Only the account this pedigree is saved to can delete it.
                </p>
              ) : !deleteExpanded ? (
                <button
                  onClick={() => setDeleteExpanded(true)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Delete this pedigree…
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-gray-500">
                    This will permanently delete the pedigree and cannot be undone.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleDeletePedigree}
                      className="px-3 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
                    >
                      Delete permanently
                    </button>
                    <button
                      onClick={() => setDeleteExpanded(false)}
                      className="px-3 py-1 text-xs border rounded hover:bg-gray-50 transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const MIN_GRID = 4;
const MAX_GRID = 80;

/**
 * The grid size box. Typing only edits the text; the value is applied once,
 * on blur or Enter, clamped to 4..80, so typing "45" is one undo entry and
 * pins are rounded once. An empty or non-numeric box reverts. Closing the
 * dialog (Escape) also applies it.
 */
function GridSizeInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  // Latest state for the unmount commit: Escape (and any other way of
  // closing the dialog) unmounts the box without a blur. `sent` stops a blur
  // and the unmount that follows it from committing twice.
  const latest = useRef({ text, value, onCommit, sent: value });
  latest.current = { ...latest.current, text, value, onCommit };
  // A new value from outside (undo, another tab) replaces the text.
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(value));
    latest.current.sent = value;
  }

  function commit(raw: string) {
    const cur = latest.current;
    const v = parseInt(raw, 10);
    if (isNaN(v)) { setText(String(cur.value)); return; }
    const clamped = Math.min(MAX_GRID, Math.max(MIN_GRID, v));
    setText(String(clamped));
    if (clamped === cur.value || clamped === cur.sent) return;
    cur.sent = clamped;
    cur.onCommit(clamped);
  }
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => commitRef.current(latest.current.text), []);

  return (
    <input
      type="number"
      min={MIN_GRID}
      max={MAX_GRID}
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={() => commit(text)}
      onKeyDown={e => {
        if (e.key === "Enter") { e.preventDefault(); commit(text); }
      }}
      aria-label="Grid size"
      className="w-16 text-xs border rounded px-1.5 py-0.5"
    />
  );
}
