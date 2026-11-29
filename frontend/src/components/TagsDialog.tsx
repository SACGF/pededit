import { useEffect, useState } from "react";
import { CONDITIONS_AND_TAGS, isConditionTag, peopleWithTag } from "@/pedigree/conditions";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ArrowUp, ArrowDown, Trash2, Plus, BookmarkPlus } from "lucide-react";
import type { CarrierFill, Tag, TagFill, TagStyle } from "@pedigree-editor/layout-engine";
import { TAG_FILL_OPTIONS, CARRIER_FILL_OPTIONS, fillLayers, tagFillMode } from "../pedigree/tagFills";
import { usePedigreeFields } from "../store/usePedigreeStore";
import { useAppStore } from "../store/useAppStore";
import { tagPresetApi, type TagPresetPayload } from "../api/client";
import {
  TAG_PALETTE, TAG_STYLE_LABELS, sectionName, sectionCount, carrierFillClash,
  pedigreeTags, quadrantTags, nextTagColor, unusedTagSuggestions, FIXED_QUADRANTS,
} from "../pedigree/tags";

interface TagsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STYLES: TagStyle[] = ["quadrant", "dot", "text"];

/** What the style select shows: the code's "quadrant" is a section, which can be the whole symbol or a half. */
const STYLE_NAMES: Record<TagStyle, string> = { quadrant: "section", dot: "dot", text: "text" };

// ── Colour picker ─────────────────────────────────────────────────────────────

function ColorSwatch({ color, style, fill, size = 14 }: { color: string; style: TagStyle; fill?: TagFill; size?: number }) {
  if (style === "quadrant" && fill && fill !== "solid") {
    // A whole-swatch sample of the pattern, from the same geometry as the symbols.
    const box = { x: 0, y: 0, size };
    const d = `M0 0H${size}V${size}H0Z`;
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="inline-block shrink-0 border border-black/20" data-fill-swatch={fill}>
        {fillLayers(fill, color, d, box).map((l, i) => (
          <path key={i} d={l.d} fill={l.fill} stroke={l.stroke} strokeWidth={l.strokeWidth} />
        ))}
      </svg>
    );
  }
  return (
    <span
      className="inline-block shrink-0 border border-black/20"
      style={{ width: size, height: size, background: color, borderRadius: style === "dot" ? "50%" : 0 }}
    />
  );
}

function ColorPicker({ tag, onChange }: { tag: Tag; onChange: (color: string) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" title="Colour" className="p-0.5 rounded hover:bg-gray-100">
          <ColorSwatch color={tag.color} style={tag.style} fill={tag.fill} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" side="bottom" align="start">
        <div className="grid grid-cols-5 gap-1 mb-2">
          {TAG_PALETTE.map(c => (
            <button
              key={c}
              type="button"
              title={c}
              onClick={() => onChange(c)}
              className={`w-5 h-5 border ${c === tag.color ? "border-black ring-1 ring-black" : "border-black/20"}`}
              style={{ background: c }}
            />
          ))}
        </div>
        <label className="flex items-center gap-2 text-[10px] text-gray-500">
          Custom
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(tag.color) ? tag.color : "#000000"}
            onChange={e => onChange(e.target.value)}
            className="w-6 h-5 p-0 border-0 bg-transparent cursor-pointer"
          />
        </label>
      </PopoverContent>
    </Popover>
  );
}

// ── Main dialog ───────────────────────────────────────────────────────────────

export function TagsDialog({ open, onOpenChange }: TagsDialogProps) {
  const { pedigree, addTag, updateTag, deleteTag, moveTag } = usePedigreeFields("pedigree", "addTag", "updateTag", "deleteTag", "moveTag");
  const { isAuthenticated } = useAppStore();
  const tags = pedigreeTags(pedigree);
  const quads = quadrantTags(pedigree);

  const [presets, setPresets] = useState<TagPresetPayload[]>([]);
  const [presetsError, setPresetsError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !isAuthenticated) return;
    // A list that arrives after the dialog closed, or after a newer one, is dropped.
    let live = true;
    tagPresetApi.list()
      .then(({ data }) => { if (live) { setPresets(data); setPresetsError(null); } })
      .catch(() => { if (live) setPresetsError("Could not load your library."); });
    return () => { live = false; };
  }, [open, isAuthenticated]);

  function handleAdd() {
    // Quarters read best, so a fifth starts as a dot tag rather than turning
    // every quarter into a sixth; its style can be set to section afterwards.
    // A new section is a condition until set to trait, so it is named as one.
    const style: TagStyle = quads.length < FIXED_QUADRANTS ? "quadrant" : "dot";
    const label = style === "quadrant" ? `Condition ${quads.length + 1}` : `Tag ${tags.length - quads.length + 1}`;
    addTag({ label, color: nextTagColor(tags), style });
  }

  function handleAddFromPreset(p: TagPresetPayload) {
    addTag({
      label: p.label, color: p.color, style: p.style, abbrev: p.abbrev || undefined,
      fill: p.fill && p.fill !== "solid" ? p.fill : undefined,
      carrierFill: p.carrierFill || undefined,
      kind: p.kind === "trait" ? "trait" : undefined,
    });
  }

  async function handleSaveToLibrary(tag: Tag) {
    try {
      const { data } = await tagPresetApi.create({
        label: tag.label, color: tag.color, style: tag.style, abbrev: tag.abbrev ?? "",
        fill: tag.fill ?? "", carrierFill: tag.carrierFill ?? "", kind: tag.kind ?? "",
      });
      setPresets(prev => [...prev, data].sort((a, b) => a.label.localeCompare(b.label)));
    } catch {
      setPresetsError("Could not save to your library.");
    }
  }

  async function handleDeletePreset(id: string) {
    try {
      await tagPresetApi.delete(id);
      setPresets(prev => prev.filter(p => p.id !== id));
    } catch {
      setPresetsError("Could not remove it from your library.");
    }
  }


  const inLibrary = (tag: Tag) =>
    presets.some(p => p.label === tag.label && p.color === tag.color && p.style === tag.style
      && (p.fill || "solid") === (tag.fill ?? "solid") && (p.carrierFill || "") === (tag.carrierFill ?? "")
      && (p.kind || "condition") === (tag.kind ?? "condition"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="text-sm font-medium">{CONDITIONS_AND_TAGS}</DialogTitle>
        </DialogHeader>

        {/* min-w-0: a grid item is otherwise as wide as its widest row, and runs out of a narrow dialog. */}
        <div className="space-y-4 min-w-0">
          <p className="text-xs text-gray-500">
            A condition fills a section of the symbol for the people affected with it, and the
            same section in its carrier fill for its carriers (automatic: hatched, or its own pattern
            in a lighter tint). The order below sets which section (the whole symbol,
            a half, a quarter or a sixth, by how many are in use), the same on everyone. Its fill can be solid or a pattern (hatched,
            lines, dotted) drawn in its colour. A section set to trait is coloured only and says
            nothing about affected status, such as a cohort or a sample. Dot and text tags mark a
            genotype or a sample status under the symbol.
          </p>
          {tagFillMode(pedigree) === "monochrome" && (
            <p className="text-[10px] text-gray-500">
              Settings draws conditions and tags in black and white: every one is drawn in black, and
              conditions and traits with a solid fill get a pattern of their own.
            </p>
          )}

          {tags.length === 0 ? (
            <p className="text-xs text-gray-400">None defined yet.</p>
          ) : (
            <div className="border divide-y">
              {tags.map((tag, i) => {
                const position = tag.style !== "quadrant" ? null : sectionName(tag, pedigree);
                const condition = tag.style === "quadrant" && isConditionTag(tag);
                const clash = condition ? carrierFillClash(tag, pedigree) : null;
                return (
                  <div key={tag.id} className="px-2 py-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <ColorPicker tag={tag} onChange={color => updateTag(tag.id, { color })} />

                    <input
                      value={tag.label}
                      onChange={e => updateTag(tag.id, { label: e.target.value })}
                      placeholder="Label"
                      className="flex-1 basis-0 w-0 min-w-[6rem] h-6 px-1.5 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-black"
                    />

                    <select
                      value={tag.style}
                      onChange={e => updateTag(tag.id, { style: e.target.value as TagStyle })}
                      title={TAG_STYLE_LABELS[tag.style]}
                      className="h-6 text-xs border rounded px-1 bg-white"
                    >
                      {STYLES.map(st => <option key={st} value={st}>{STYLE_NAMES[st]}</option>)}
                    </select>

                    {tag.style === "quadrant" && (
                      <select
                        name="tag-fill"
                        aria-label="Fill"
                        value={tag.fill ?? "solid"}
                        onChange={e => {
                          const fill = e.target.value as TagFill;
                          updateTag(tag.id, { fill: fill === "solid" ? undefined : fill });
                        }}
                        title="How it fills its section of the symbol, in its colour"
                        className="h-6 w-28 shrink-0 text-xs border rounded px-1 bg-white"
                      >
                        {TAG_FILL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    )}

                    {condition && (
                      <select
                        name="tag-carrier-fill"
                        aria-label="Carrier fill"
                        value={tag.carrierFill ?? ""}
                        onChange={e => {
                          const carrierFill = e.target.value as CarrierFill | "";
                          updateTag(tag.id, { carrierFill: carrierFill || undefined });
                        }}
                        title="Carrier fill: how its carriers fill its section, in its colour. Never solid, which reads as affected."
                        className="h-6 w-36 shrink-0 text-xs border rounded px-1 bg-white"
                      >
                        <option value="">Carrier: automatic</option>
                        {CARRIER_FILL_OPTIONS.map(o => <option key={o.value} value={o.value}>Carrier: {o.label.toLowerCase()}</option>)}
                      </select>
                    )}

                    {tag.style === "quadrant" && (
                      <select
                        name="tag-kind"
                        aria-label="Meaning"
                        value={tag.kind ?? "condition"}
                        onChange={e => updateTag(tag.id, { kind: e.target.value === "trait" ? "trait" : undefined })}
                        title="Condition: the person is affected with it (NSGC shading). Trait: a coloured section only, not affected status."
                        className="h-6 w-24 shrink-0 text-xs border rounded px-1 bg-white"
                      >
                        <option value="condition">Condition</option>
                        <option value="trait">Trait</option>
                      </select>
                    )}

                    {tag.style === "text" && (
                      <input
                        value={tag.abbrev ?? ""}
                        onChange={e => updateTag(tag.id, { abbrev: e.target.value || undefined })}
                        placeholder="abbrev"
                        title="Short text drawn under the symbol"
                        className="w-14 shrink-0 h-6 px-1.5 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-black"
                      />
                    )}

                    <span className="w-16 shrink-0 text-[10px] text-gray-400 truncate" title={position?.title} data-tag-section={position?.name}>
                      {position?.name}
                    </span>

                    <span className="w-5 shrink-0 text-[10px] text-gray-400 text-right" title="People with this">
                      {peopleWithTag(pedigree, tag.id)}
                    </span>

                    <IconButton title="Move up" disabled={i === 0} onClick={() => moveTag(tag.id, -1)}>
                      <ArrowUp size={12} />
                    </IconButton>
                    <IconButton title="Move down" disabled={i === tags.length - 1} onClick={() => moveTag(tag.id, 1)}>
                      <ArrowDown size={12} />
                    </IconButton>
                    {isAuthenticated && (
                      <IconButton
                        title={inLibrary(tag) ? "Already in your library" : "Save to my library"}
                        disabled={inLibrary(tag) || !tag.label.trim()}
                        onClick={() => handleSaveToLibrary(tag)}
                      >
                        <BookmarkPlus size={12} />
                      </IconButton>
                    )}
                    <IconButton title="Delete" destructive onClick={() => deleteTag(tag.id)}>
                      <Trash2 size={12} />
                    </IconButton>
                  </div>
                  {clash && (
                    <p className="mt-0.5 text-[10px] text-gray-500" data-carrier-fill-clash>
                      Carriers in this fill would look like {clash.kind === "carrier" ? "a carrier with no condition recorded"
                        : clash.tag.id === tag.id ? "someone affected with it" : `someone with "${clash.tag.label}"`}, so
                      they are drawn in a lighter tint of it.
                    </p>
                  )}
                  </div>
                );
              })}
            </div>
          )}

          {sectionCount(pedigree) > FIXED_QUADRANTS && (
            <p className="text-[10px] text-gray-500" data-section-count={sectionCount(pedigree)}>
              More than four conditions and traits: every symbol is divided into {sectionCount(pedigree)} equal
              sections, and each condition keeps its section on everyone.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={handleAdd}>
              <Plus size={12} /> Add condition or tag
            </Button>
            {unusedTagSuggestions(pedigree).map(s => (
              <button
                key={s.label}
                type="button"
                title={`Add a text tag "${s.label}"`}
                onClick={() => addTag({ ...s })}
                className="h-7 px-2 text-[11px] font-mono border rounded hover:bg-gray-100"
              >
                + {s.abbrev}
              </button>
            ))}
          </div>

          {isAuthenticated && (
            <div className="border-t pt-3">
              <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">
                My library
              </div>
              {presetsError && <p className="text-[10px] text-red-600 mb-1">{presetsError}</p>}
              {presets.length === 0 ? (
                <p className="text-[10px] text-gray-400">
                  Save a condition or tag with the bookmark button to reuse it in other pedigrees.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {presets.map(p => (
                    <li key={p.id} className="flex items-center gap-2 text-xs">
                      <ColorSwatch color={p.color} style={p.style} size={10} />
                      <span className="flex-1 truncate">{p.label}</span>
                      <span className="text-[10px] text-gray-400">{STYLE_NAMES[p.style]}</span>
                      <button
                        type="button"
                        onClick={() => handleAddFromPreset(p)}
                        className="text-[10px] px-1.5 py-0.5 border rounded hover:bg-gray-100"
                      >
                        Add
                      </button>
                      <IconButton title="Remove from library" destructive onClick={() => handleDeletePreset(p.id)}>
                        <Trash2 size={11} />
                      </IconButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function IconButton({
  title, onClick, disabled, destructive, children,
}: { title: string; onClick: () => void; disabled?: boolean; destructive?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`p-1 rounded transition-colors
        ${destructive ? "text-gray-400 hover:text-red-600 hover:bg-red-50" : "text-gray-500 hover:text-black hover:bg-gray-100"}
        disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent`}
    >
      {children}
    </button>
  );
}
