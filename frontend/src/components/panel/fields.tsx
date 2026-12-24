import type { HTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { worstSeverity, type Problem, type ProblemField } from "@/pedigree/validation";
import { PROBLEM_COLOR, ProblemIcon } from "@/components/ProblemsMenu";
import { ProblemFixes } from "@/components/ProblemFixes";
import { actionAttrs, type ControlAction } from "@/pedigree/actionInventory";

// The parts of the side panel's forms that every section uses.

export interface ProblemProps {
  /** The person the problems are about, and the field (`data-problem-field`, which the problems list focuses). */
  problemFor?: string;
  problemField?: ProblemField;
  problems?: Problem[];
}

/** What a form passes down so a section can mark its own fields. */
export type ProblemsOn = (field: ProblemField) => ProblemProps;

/** A dropdown in an inline `Field`: it fills the control column. */
export const SELECT = "w-full min-w-0 h-7 border rounded px-1 text-xs bg-white focus:outline-hidden focus:ring-1 focus:ring-black";

/**
 * A labelled field. `inline` puts the label in a narrow column beside the
 * control, for single-line controls, so each takes one row; a long
 * label wraps. Messages and warnings go under the control.
 */
export function Field({ label, inline, children, action, ...problem }: { label: string; inline?: boolean; children: ReactNode; action?: ControlAction } & ProblemProps) {
  if (inline) {
    return (
      <div className="flex items-start gap-2" {...actionAttrs(action)}>
        <Label className="w-[4.5rem] shrink-0 min-h-7 flex items-center text-xs leading-tight text-gray-600">{label}</Label>
        <div className="flex-1 min-w-0">
          <ProblemHighlight {...problem}>{children}</ProblemHighlight>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1" {...actionAttrs(action)}>
      <Label className="text-xs text-gray-600">{label}</Label>
      <ProblemHighlight {...problem}>{children}</ProblemHighlight>
    </div>
  );
}

/**
 * Editor warnings: a thin outline round the field and each message under
 * it, amber for a warning and red for an error, so they stand out from the
 * grey help text, with a one-click fix when the rule has one. Nothing when there are none.
 */
export function ProblemHighlight({ children, problemFor, problemField, problems = [] }: { children: ReactNode } & ProblemProps) {
  const severity = worstSeverity(problems);
  return (
    <div
      data-problem-for={problemField ? problemFor : undefined}
      data-problem-field={problemField}
      data-problem-severity={severity}
      className={`space-y-1${severity ? ` rounded-sm outline outline-1 outline-offset-2 ${severity === "error" ? "outline-red-600" : "outline-amber-400"}` : ""}`}
    >
      {children}
      {problems.map(p => (
        <ProblemMessage key={p.id} severity={p.severity} data-problem-message={p.id}>
          {p.message}
          <ProblemFixes problem={p} />
        </ProblemMessage>
      ))}
    </div>
  );
}

/**
 * A warning or error under a control. Also used without a `Problem` when
 * what was entered is not drawn or not read ("Not drawn on the chart"): that
 * is not a mistake in the data, so it is not in the problems list, but the
 * grey of a `Hint` is easy to miss.
 */
export function ProblemMessage({ severity = "warning", className = "", children, ...rest }: { severity?: Problem["severity"] } & HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={`flex items-start gap-1 rounded-sm px-0.5 py-0.5 text-[11px] leading-snug ${PROBLEM_COLOR[severity]} ${severity === "error" ? "bg-red-50" : "bg-amber-50"} ${className}`} {...rest}>
      <span className="mt-px"><ProblemIcon severity={severity} size={10} /></span>
      <span>{children}</span>
    </p>
  );
}

/** The value of a select's `MixedOption`. */
export const MIXED = "mixed";

/**
 * A select's choice for several people who differ: shown while they do, and
 * never offered in the list, so choosing anything applies it to everyone.
 */
export function MixedOption() {
  return <option value={MIXED} disabled hidden>Mixed</option>;
}

/**
 * A checkbox for one person or for several. `mixed`, when several differ,
 * draws the dash (`indeterminate`, which only script can set); the browser
 * then ticks it on a click, so a click sets everyone and the next clears.
 */
export function MixedCheckbox({ mixed, ...props }: { mixed?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="checkbox"
      ref={el => { if (el) el.indeterminate = !!mixed; }}
      aria-checked={mixed ? "mixed" : undefined}
      {...props}
    />
  );
}

/** A checkbox with its text after it. `className` is the row's, for the few rows laid out differently. */
export function CheckboxRow({ label, checked, mixed, onChange, name, ariaLabel, title, disabled, action, className = "flex items-center gap-2 cursor-pointer" }: {
  label: ReactNode;
  action: ControlAction;
  checked: boolean;
  /** Several people who differ (`MixedCheckbox`). */
  mixed?: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label className={className} title={title} {...actionAttrs(action)}>
      <MixedCheckbox
        mixed={mixed}
        name={name}
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={e => onChange(e.target.checked)}
        className="accent-black"
      />
      <span>{label}</span>
    </label>
  );
}

/**
 * A dropdown of one field's options, with a first option (`none`) that
 * clears the field: the empty choice is handed back as undefined.
 */
export function OptionSelect<T extends string>({ value, onChange, label, options, none = "None", name, disabled, title, action, className = SELECT }: {
  value: T | undefined;
  action: ControlAction;
  onChange: (value: T | undefined) => void;
  /** The aria-label. */
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean; title?: string }[];
  none?: string;
  name?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <select
      name={name}
      value={value ?? ""}
      aria-label={label}
      disabled={disabled}
      title={title}
      {...actionAttrs(action)}
      onChange={e => onChange((e.target.value || undefined) as T | undefined)}
      className={className}
    >
      <option value="">{none}</option>
      {options.map(o => (
        <option key={o.value} value={o.value} disabled={o.disabled} title={o.title}>{o.label}</option>
      ))}
    </select>
  );
}

/** The small grey note under a control: help, not a warning (`ProblemMessage`). */
export function Hint({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={`text-[10px] text-gray-500${className ? ` ${className}` : ""}`} {...rest} />;
}
