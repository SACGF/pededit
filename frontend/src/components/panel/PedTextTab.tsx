import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { usePedigreeStore } from "../../store/usePedigreeStore";
import { applyPedText, startPedText, PED_TEXT_PLACEHOLDER, type PedTextMark, type PedTextSession } from "../../store/pedigree/pedText";

/** Typing is read this long after it stops. */
const READ_DELAY_MS = 250;
/** Line height and padding of the box, in px: the marks behind the text are placed with them. */
const LINE_PX = 20;
const PAD_PX = 8;
/** Lines kept in view above a line gone to from a message. */
const LINES_ABOVE = 2;
/** Messages listed before "and N more". */
const MAX_MARKS_SHOWN = 5;

interface Reading { marks: PedTextMark[]; note: string | null }

interface Doc {
  session: PedTextSession;
  /** The pedigree the text matches: the session's base, or the last reading applied to it. */
  applied: Pedigree;
  text: string;
  reading: Reading;
}

function openDoc(pedigree: Pedigree, familyId?: string): Doc {
  const { session, text } = startPedText(pedigree, familyId);
  // The text of a pedigree has no errors, but can have warnings.
  const { marks, note } = applyPedText(session, text);
  return { session, applied: pedigree, text, reading: { marks, note } };
}

/**
 * The side panel's Text tab (#218): the pedigree as PED text, edited in
 * place with the chart beside it as the drawing (`store/pedigree/pedText.ts`).
 *
 * Whichever side was touched last writes the other. Typing is read after a
 * pause and applied to the pedigree the text was written from, as one undo
 * step for the whole stretch of typing. Any other change to the pedigree (an
 * edit on the chart, undo, opening another) writes the text again from it.
 * While the text has errors nothing is applied, so the chart keeps what the
 * last good text said, and the rows at fault are underlined.
 *
 * The underlines are drawn on a copy of the text behind the textarea, which
 * cannot style part of its own text: same font, padding and scroll position,
 * the copy's letters transparent.
 */
export function PedTextTab() {
  const pedigree = usePedigreeStore(s => s.pedigree);
  const editAsText = usePedigreeStore(s => s.editAsText);
  const [doc, setDoc] = useState(() => openDoc(pedigree));
  // The pedigree is not the one the text matches: write the text from it.
  // During render, so the old text is never drawn beside the new chart.
  if (doc.applied !== pedigree) setDoc(openDoc(pedigree, doc.session.familyId));
  const { text, reading } = doc;
  const current = useRef(doc);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  /** The text last copied, or that the browser refused. */
  const [copied, setCopied] = useState<{ text: string } | "failed" | null>(null);

  /** Read the text and apply it. `leaving`: the tab is going away, so there is nothing to draw. */
  function read(leaving = false) {
    timer.current = null;
    const { session, text: typed, applied } = current.current;
    const result = applyPedText(session, typed);
    session.familyId = result.familyId;
    const now = result.pedigree ? editAsText(result.pedigree, session.base) : applied;
    if (leaving) return;
    // With the store's change in one render: drawn apart, the new pedigree
    // would meet the old `applied` and the text would be written again.
    flushSync(() => setDoc(d => d.session === session ? { ...d, applied: now, reading: { marks: result.marks, note: result.note } } : d));
  }

  const readNow = (leaving = false) => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    read(leaving);
  };

  // Typing not yet read is read when the tab is left. Declared before the
  // effect below, whose cleanup would drop it.
  useLayoutEffect(() => () => readNow(true), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing not yet read is dropped when the text is written again from the pedigree.
  useLayoutEffect(() => () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } }, [doc.session]);
  useLayoutEffect(() => { current.current = doc; });

  function onChange(value: string) {
    current.current = { ...current.current, text: value };
    setDoc(d => ({ ...d, text: value }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(read, READ_DELAY_MS);
  }

  const syncScroll = () => {
    if (backdrop.current && input.current) {
      backdrop.current.scrollTop = input.current.scrollTop;
      backdrop.current.scrollLeft = input.current.scrollLeft;
    }
  };
  useEffect(syncScroll);

  const lines = text.split("\n");
  const worst = new Map<number, PedTextMark[]>();
  for (const m of reading.marks) if (m.line !== null) worst.set(m.line, [...(worst.get(m.line) ?? []), m]);
  const severityOf = (line: number) => {
    const marks = worst.get(line);
    return !marks ? null : marks.some(m => m.severity === "error") ? "error" : "warning";
  };
  const errors = reading.marks.filter(m => m.severity === "error");
  const warnings = reading.marks.filter(m => m.severity === "warning");

  // The message of the row under the pointer, as an editor shows one on hover.
  function onMouseMove(e: MouseEvent<HTMLTextAreaElement>) {
    const box = e.currentTarget;
    const line = Math.floor((e.clientY - box.getBoundingClientRect().top + box.scrollTop - PAD_PX) / LINE_PX) + 1;
    const title = (worst.get(line) ?? []).map(m => m.message).join("\n");
    if (box.title !== title) box.title = title;
  }

  function goTo(line: number | null) {
    const box = input.current;
    if (!box || line === null) return;
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    box.focus();
    box.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    box.scrollTop = Math.max(0, (line - 1 - LINES_ABOVE) * LINE_PX);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ text });
    } catch {
      setCopied("failed");
    }
  }

  const font = "font-mono text-xs leading-5 whitespace-pre [tab-size:8]";
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3" role="tabpanel" data-testid="panel-text">
      <div className="relative min-h-40 flex-1 rounded border border-gray-300 focus-within:border-gray-500">
        <div ref={backdrop} aria-hidden className={`absolute inset-0 overflow-hidden p-2 text-transparent ${font}`}>
          {lines.map((line, k) => {
            const severity = severityOf(k + 1);
            return (
              <div key={k} data-mark={severity ?? undefined}>
                <span className={
                  severity === "error" ? "bg-red-50 underline decoration-red-600 decoration-wavy [text-decoration-skip-ink:none]"
                  : severity === "warning" ? "underline decoration-amber-500 decoration-wavy [text-decoration-skip-ink:none]"
                  : undefined
                }>{line || " "}</span>
              </div>
            );
          })}
        </div>
        <textarea
          ref={input}
          value={text}
          onChange={e => onChange(e.target.value)}
          onBlur={() => readNow()}
          onScroll={syncScroll}
          onMouseMove={onMouseMove}
          placeholder={PED_TEXT_PLACEHOLDER}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="PED text"
          aria-invalid={errors.length > 0}
          data-testid="ped-text-input"
          className={`absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent p-2 outline-none placeholder:text-gray-400 ${font}`}
        />
      </div>

      {errors.length > 0 && (
        <div className="text-xs text-red-700" data-testid="ped-text-errors">
          <div className="mb-1">The chart shows the last text without errors.</div>
          <MarkList marks={errors} onGoTo={goTo} />
        </div>
      )}
      {warnings.length > 0 && (
        <div className="text-xs text-amber-700" data-testid="ped-text-warnings">
          <MarkList marks={warnings} onGoTo={goTo} />
        </div>
      )}
      {reading.note && <p className="text-xs text-gray-600" data-testid="ped-text-note">{reading.note}</p>}

      <p className="text-xs text-gray-500">
        One person a row: family, person, father, mother, sex (1 = male, 2 = female, 0 = unknown),
        affected (1 = no, 2 = yes). <code>0</code> is no parent. Spaces or tabs between columns.
      </p>
      <p className="text-xs text-gray-500">
        A row changes only what it says. Dates, conditions, notes and everything else recorded on the chart stay.
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 disabled:text-gray-300"
          disabled={text === ""}
          onClick={copy}
          data-testid="ped-text-copy"
        >
          {copied !== null && copied !== "failed" && copied.text === text ? "Copied" : "Copy"}
        </button>
        {copied === "failed" && <span className="text-xs text-red-600">The browser refused to copy. Select the text and copy it instead.</span>}
      </div>
    </div>
  );
}

/** The first messages (`MAX_MARKS_SHOWN`), each a button that selects its row. */
function MarkList({ marks, onGoTo }: { marks: PedTextMark[]; onGoTo: (line: number | null) => void }) {
  return (
    <ul className="space-y-0.5">
      {marks.slice(0, MAX_MARKS_SHOWN).map((m, k) => (
        <li key={k}>
          {m.line === null ? m.message : (
            <button type="button" className="text-left hover:underline" onClick={() => onGoTo(m.line)}>
              Line {m.line}: {m.message}
            </button>
          )}
        </li>
      ))}
      {marks.length > MAX_MARKS_SHOWN && <li className="italic">and {marks.length - MAX_MARKS_SHOWN} more</li>}
    </ul>
  );
}
