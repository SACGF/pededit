import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Hint } from "@/components/panel/fields";
import { spelledDate } from "@/pedigree/dateRanges";
import { DATE_ORDER_LABELS, shownDate, typedDate } from "@/utils/dateOrder";
import { useDateOrder } from "@/utils/useDateOrder";

/**
 * A date typed as text, so a year alone can be entered where `partial`. It is
 * read and shown in the browser's date order (`utils/dateOrder.ts`) and
 * stored year first; the date it was read as is spelled out below, so a day
 * and month the wrong way round can be seen. Text that is not a date is
 * stored as typed, and its warning says so.
 *
 * While someone types, the field keeps their text, until the stored value
 * changes under it (undo) or they leave the field. Give it a `key` per
 * person: selecting someone else need not blur it.
 */
export function DateInput({ value, onChange, label, about, partial = false }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** The tooltip, before the forms a date can take. */
  about: string;
  partial?: boolean;
}) {
  const order = useDateOrder();
  const [draft, setDraft] = useState<{ text: string; stored: string } | null>(null);
  const form = DATE_ORDER_LABELS[order];
  const spelled = spelledDate(value);
  return (
    <>
      <Input
        value={draft && draft.stored === value ? draft.text : shownDate(value, order)}
        aria-label={label}
        title={`${about} ${partial ? `A year alone (YYYY) or a full date (${form})` : `A full date (${form})`}. The order is in Settings.`}
        onChange={e => {
          const text = e.target.value;
          const stored = text.trim() ? typedDate(text, order) ?? text : "";
          setDraft({ text, stored });
          onChange(stored);
        }}
        onBlur={() => setDraft(null)}
        className="h-7 text-xs"
        placeholder={partial ? `YYYY or ${form}` : form}
      />
      {spelled && <Hint>{spelled}</Hint>}
    </>
  );
}
