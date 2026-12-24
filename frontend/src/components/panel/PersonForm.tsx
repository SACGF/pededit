import { useState, type ReactNode } from "react";
import type { Individual, Pedigree, LifeStatus, Adoption, FetalSexMethod, GenderIdentity, GroupSize } from "@pedigree-editor/layout-engine";
import { usePedigreeFields, usePedigreeStore } from "@/store/usePedigreeStore";
import { Input } from "@/components/ui/input";
import { ConditionsAndTags } from "@/components/ConditionsAndTags";
import { fieldProblems, visibleProblems } from "@/components/problemList";
import { FETAL_SEX_METHOD_OPTIONS, LIFE_STATUS_LOCKED_TITLE, LIFE_STATUS_OPTIONS, lifeStatusLocked } from "@/pedigree/lifeStatus";
import { probandTitle } from "@/pedigree/proband";
import { ADOPTION_OPTIONS } from "@/pedigree/adoption";
import { GENDER_IDENTITY_OPTIONS, assignedAtBirthText, drawsGender } from "@/pedigree/gender";
import { twinSetOf } from "@/pedigree/twins";
import { HIDE_PERSON_TITLE, hidingProblem } from "@/pedigree/collapse";
import { actionAttrs } from "@/pedigree/actionInventory";
import { DateInput } from "./DateInput";
import { ageText, showsNotes } from "@/pedigree/labels";
import type { ProblemField } from "@/pedigree/validation";
import {
  CONDITION_NOT_RECORDED, affectedControlOn, affectedStatusOf, conditionMode, plainAffected, plainCarrier, resolvePlainAffected, soleCondition,
} from "@/pedigree/conditions";
import { PRESYMPTOMATIC_TITLE, carrierStatusOf, personTagRows } from "@/pedigree/batch";
import { symbolPaint, PLAIN_CARRIER_TAG } from "@/pedigree/tags";
import { childrenOf } from "@/pedigree/graph";
import { ChevronRight } from "lucide-react";
import { CheckboxRow, Field, Hint, OptionSelect, ProblemHighlight, ProblemMessage, SELECT, type ProblemsOn } from "./fields";
import { EvaluationsForm } from "./EvaluationsForm";
import { TwinsForm } from "./TwinsForm";
import { CarrierSelect, SexControl } from "./StatusControls";
import { AssistedForm } from "./AssistedForm";
import { PartnersForm, RelatednessSection } from "./CoupleSections";

/** The Person tab for one selected person. */
export function PersonForm({ individual, onManageTags }: { individual: Individual; onManageTags?: () => void }) {
  const { pedigree, updateIndividual, setAge, setSex, setDeceased, setDateOfDeath, setCarrier, setPresymptomatic, setFamilyHistoryUnknown, setLifeStatus, setKaryotype, setVsc, setAdopted, setOnset, setAffected, setAffectedUnknown, setProband, setConsultand, setConditionStatus, setIndividualTag, updateCanvasSettings } = usePedigreeFields("pedigree", "updateCanvasSettings", "updateIndividual", "setAge", "setSex", "setDeceased", "setDateOfDeath", "setCarrier", "setPresymptomatic", "setFamilyHistoryUnknown", "setLifeStatus", "setKaryotype", "setVsc", "setAdopted", "setOnset", "setAffected", "setAffectedUnknown", "setProband", "setConsultand", "setConditionStatus", "setIndividualTag");
  // A pregnancy or pregnancy loss cannot have a partner or children, and vice versa.
  const isLifeStatusLocked = lifeStatusLocked(pedigree, individual);
  // With any condition defined, conditions are recorded only in "Conditions and tags" and
  // Status keeps the plain flags, affected or carrier with no condition recorded.
  const withConditions = conditionMode(pedigree) !== "plain";
  // Editor warnings on a field: highlighted, with the message under it.
  const visible = usePedigreeStore(visibleProblems);
  const problemsOn = (field: ProblemField) => ({ problemFor: individual.id, problemField: field, problems: fieldProblems(visible, individual.id, field) });
  // The rarely set fields fold into two lines, one for the body (pregnancy,
  // twins, karyotype, VSC, group) and one for how the family is made up
  // (adoption, gender identity, donors and surrogates). Each stays folded
  // while none of its fields is set for this person. Opening one keeps it
  // open across selections, since the form is not keyed by person. A
  // warning on one of its fields opens it too.
  const [bodyOpen, setBodyOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const warned = (fields: ProblemField[]) => fields.some(f => fieldProblems(visible, individual.id, f).length > 0);
  const showBody = bodyOpen || hasBodyDetails(pedigree, individual) || warned(["lifeStatus"]);
  const showFamily = familyOpen || hasFamilyDetails(pedigree, individual) || warned(["reproductiveRole", "carriedBy"]);

  // One list, most used first: who and their status, then dates, then
  // conditions, then the rarer fields. Headings only where a section is a
  // list (conditions, evaluations, partners) or read-only (relatedness).
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Field inline label="Name" action="person.name">
          <Input
            value={individual.name ?? ""}
            aria-label="Name"
            onChange={e => updateIndividual(individual.id, { name: e.target.value })}
            className="h-7 text-sm"
            placeholder="Full name"
          />
        </Field>

        <SexControl
          ids={[individual.id]}
          sex={individual.sex}
          atBirth={!!individual.genderIdentity && !individual.lifeStatus}
          onSex={sex => setSex(individual.id, sex)}
          action="person.sex"
        />

        <div className="text-xs text-gray-600 space-y-1" data-testid="status">
          {withConditions ? (
            <PlainStatusForm individual={individual} problemsOn={problemsOn} />
          ) : (
            <>
              {/* Same rule as A and the more menu. */}
              <ProblemHighlight {...problemsOn("affected")}>
                <CheckboxRow action="person.affected"
                  name="affected"
                  label="Affected"
                  checked={affectedControlOn(individual, pedigree)}
                  onChange={on => setAffected(individual.id, on)}
                />
              </ProblemHighlight>
              {affectedControlOn(individual, pedigree) && (
                <OnsetInput value={individual.onset} onChange={v => setOnset(individual.id, null, v)} />
              )}
              {/* One carrier status: the plain carrier, or the presymptomatic vertical line. */}
              <ProblemHighlight {...problemsOn("carrier")}>
                <CarrierSelect
                  action={["person.carrier", "person.presymptomatic"]}
                  status={carrierStatusOf(individual, pedigree)}
                  onChange={status => {
                    if (status === "carrier") setCarrier(individual.id, true);
                    else if (status === "presymptomatic") setPresymptomatic(individual.id, true);
                    else if (individual.presymptomatic) setPresymptomatic(individual.id, false);
                    else setCarrier(individual.id, false);
                  }}
                />
              </ProblemHighlight>
            </>
          )}
          {/* Unknown is neither affected nor unaffected: ticking it clears affected and its conditions. */}
          <CheckboxRow action="person.affectedUnknown"
            name="affectedUnknown"
            label="Affected status not known"
            title="Draws a ? inside the symbol, and is written as unknown (0) in PED"
            checked={affectedStatusOf(individual, pedigree) === "unknown"}
            onChange={on => setAffectedUnknown(individual.id, on)}
          />
          {/* Affected and a plain carrier is a warning, which says the mark is hidden. */}
          {plainCarrier(individual, pedigree) && !problemsOn("carrier").problems.concat(problemsOn("conditions").problems).some(p => p.rule === "affected-and-carrier") && !symbolPaint(individual, pedigree).dot
            && !symbolPaint(individual, pedigree).sectors.some(x => x.tag === PLAIN_CARRIER_TAG) && (
            <ProblemMessage className="ml-5">
              Not drawn: the affected fill replaces the carrier mark. Use a gene result tag to show it.
            </ProblemMessage>
          )}
          {/* Deceased alone means date unknown; a date of death ticks it, unticking clears the date. */}
          <CheckboxRow action="person.deceased" name="deceased" label="Deceased" checked={!!individual.deceased} onChange={on => setDeceased(individual.id, on)} />
          <CheckboxRow action="person.familyHistoryUnknown"
            name="familyHistoryUnknown"
            label="Family history not known"
            title="Draws a ? above the symbol (NSGC)"
            checked={!!individual.familyHistoryUnknown}
            onChange={on => setFamilyHistoryUnknown(individual.id, on)}
          />
          <div className="flex items-start gap-4">
            <CheckboxRow action="person.proband"
              name="proband"
              label="Proband"
              title={probandTitle(pedigree, individual)}
              checked={!!individual.proband}
              onChange={() => setProband(individual.id)}
            />
            <ProblemHighlight {...problemsOn("consultand")}>
              <CheckboxRow action="person.consultand"
                name="consultand"
                label="Consultand"
                title="The person seeking counselling: an arrow without the P. A proband who is also the consultand keeps the P."
                checked={!!individual.consultand}
                onChange={on => setConsultand(individual.id, on)}
              />
            </ProblemHighlight>
          </div>
        </div>

        {/* Text, not the browser date picker, so a year alone can be entered, as for death. */}
        <Field inline label="Born" action="person.dob" {...problemsOn("dob")}>
          <DateInput
            key={individual.id}
            partial
            value={individual.dob ?? ""}
            label="Date of birth"
            about="Date of birth."
            onChange={dob => updateIndividual(individual.id, { dob: dob || undefined })}
          />
        </Field>

        <Field inline label="Died" action="person.dod" {...problemsOn("dod")}>
          <DateInput
            key={individual.id}
            partial
            value={individual.dod ?? ""}
            label="Date of death"
            about="Date of death. Entering one ticks Deceased."
            onChange={dod => setDateOfDeath(individual.id, dod || undefined)}
          />
        </Field>

        <Field inline label="Age" action="person.age" {...problemsOn("age")}>
          <Input
            value={individual.age ?? ""}
            onChange={e => setAge(individual.id, e.target.value)}
            className="h-7 text-xs"
            placeholder="e.g. 50s, d. 72"
            aria-label="Age"
          />
          {individual.age?.trim() && (individual.dob || (individual.deceased && individual.dod)) ? (
            <Hint>Shown under the symbol in place of the years of birth and death.</Hint>
          ) : !individual.age?.trim() && ageText(individual, pedigree) ? (
            <Hint>Shown under the symbol as "{ageText(individual, pedigree)}" (NSGC prefers a year or an age to the full date).</Hint>
          ) : null}
          {individual.age?.trim() && individual.ageEnteredOn && !individual.dob?.trim() && !individual.deceased && !individual.lifeStatus && (
            <Hint data-testid="age-entered-hint">The key says when this age was entered. To have it worked out instead, enter a year or date of birth and turn on "Show ages of living people" in Settings.</Hint>
          )}
        </Field>
      </div>

      <ConditionsAndTags
        pedigree={pedigree}
        {...personTagRows(individual)}
        onConditionState={(tagId, state) => setConditionStatus(individual.id, tagId, state)}
        onToggleTag={(tagId, on) => setIndividualTag(individual.id, tagId, on)}
        onset={{ of: tagId => individual.tagOnset?.[tagId] ?? "", set: (tagId, value) => setOnset(individual.id, tagId, value) }}
        actions={{ condition: "person.condition", tag: "person.tag" }}
        onManageTags={onManageTags}
      />

      <EvaluationsForm key={`evaluations-${individual.id}`} individual={individual} problems={problemsOn("evaluations")} />

      <div className="border-t pt-3 space-y-2">
        <textarea
          value={individual.notes ?? ""}
          aria-label="Notes"
          {...actionAttrs("person.notes")}
          onChange={e => updateIndividual(individual.id, { notes: e.target.value })}
          className="w-full border rounded px-2 py-1 text-sm resize-y h-14 focus:outline-hidden focus:ring-1 focus:ring-black"
          placeholder="Notes"
        />
        {individual.notes?.trim() && !showsNotes(pedigree) && (
          <ProblemMessage data-testid="notes-not-drawn">
            Not drawn on the chart: notes are turned off for this pedigree.{" "}
            <button type="button" {...actionAttrs("chrome")} className="underline hover:text-black" onClick={() => updateCanvasSettings({ showNotes: true })}>
              Show everyone&apos;s notes
            </button>
          </ProblemMessage>
        )}

        <FoldedDetails testId="more-details-body" open={showBody} onOpen={() => setBodyOpen(true)} label="Pregnancy, twin, karyotype, VSC, group">
          <Field inline label="Pregnancy / loss" {...problemsOn("lifeStatus")}>
            <OptionSelect<LifeStatus> action="person.lifeStatus"
              label="Pregnancy / loss"
              value={individual.lifeStatus}
              options={LIFE_STATUS_OPTIONS}
              disabled={isLifeStatusLocked}
              title={isLifeStatusLocked ? LIFE_STATUS_LOCKED_TITLE : undefined}
              onChange={v => setLifeStatus(individual.id, v)}
              className={`${SELECT} disabled:opacity-50`}
            />
          </Field>
          {individual.lifeStatus && <PregnancyFields individual={individual} problemsOn={problemsOn} />}

          <TwinsForm individual={individual} />

          <Field inline label="Karyotype" action="person.karyotype">
            <Input
              value={individual.karyotype ?? ""}
              aria-label="Karyotype"
              title="Written under the symbol when known (NSGC), e.g. 47,XY,+21"
              onChange={e => setKaryotype(individual.id, e.target.value)}
              className="h-7 text-xs"
              placeholder="e.g. 47,XY,+21"
            />
          </Field>

          <CheckboxRow action="person.vsc"
            name="vsc"
            label="Variation in sex characteristics (VSC)"
            title="Writes VSC under the symbol, which shows gender as for anyone (NSGC 2022). Record a karyotype or a condition too if known."
            checked={!!individual.vsc}
            onChange={on => setVsc(individual.id, on)}
            className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer"
          />

          <Field inline label="Group" action="person.groupSize" {...problemsOn("groupSize")}>
            <GroupSizeInput key={individual.id} individual={individual} />
          </Field>
        </FoldedDetails>

        <FoldedDetails testId="more-details-family" ruled open={showFamily} onOpen={() => setFamilyOpen(true)} label="Adoption, gender identity, donor, surrogate">
          <Field inline label="Adoption">
            <OptionSelect<Adoption> action="person.adoption" label="Adoption" value={individual.adopted} options={ADOPTION_OPTIONS} onChange={v => setAdopted(individual.id, v)} />
            {individual.adopted === "in" && (
              <Hint>Brackets round the symbol, dashed line to the adoptive parents.</Hint>
            )}
            {individual.adopted === "out" && (
              <Hint>Brackets round the symbol, solid line to the biological parents.</Hint>
            )}
          </Field>
          <AssistedForm key={individual.id} individual={individual} problemsOn={problemsOn} />

          {!individual.lifeStatus && (
            <Field inline label="Gender identity">
              <OptionSelect<GenderIdentity> action="person.genderIdentity"
                name="genderIdentity"
                label="Gender identity"
                none="Not recorded"
                value={individual.genderIdentity}
                options={GENDER_IDENTITY_OPTIONS}
                onChange={v => updateIndividual(individual.id, { genderIdentity: v })}
              />
              {individual.genderIdentity && (
                <Hint data-testid="gender-identity-note">
                  {drawsGender(individual, pedigree)
                    ? `The symbol shows gender identity${assignedAtBirthText(individual, pedigree) ? `, with ${assignedAtBirthText(individual, pedigree)} under it` : ""}.`
                    : "Recorded only: symbols show biological sex (Settings)."}
                  {" "}Genetics always uses sex ({individual.sex}).
                </Hint>
              )}
            </Field>
          )}
        </FoldedDetails>
      </div>

      <RelatednessSection individual={individual} />
      <PartnersForm individual={individual} />
      <HidePerson individual={individual} />
    </div>
  );
}

/** "Hide person" (#302) at the foot of the tab. Showing them again is the chip over the canvas, since a hidden person cannot be selected. */
function HidePerson({ individual }: { individual: Individual }) {
  const { pedigree, hidePeople } = usePedigreeFields("pedigree", "hidePeople");
  const problem = hidingProblem(pedigree, [individual.id]);
  return (
    <div className="border-t pt-3">
      <button
        type="button"
        {...actionAttrs("person.hide")}
        data-testid="hide-person"
        onClick={() => hidePeople([individual.id])}
        disabled={problem !== null}
        title={problem ?? HIDE_PERSON_TITLE}
        className="px-2 py-1 text-xs border border-gray-300 rounded hover:bg-gray-50 disabled:text-gray-300 disabled:hover:bg-transparent"
      >
        Hide person
      </button>
    </div>
  );
}

/**
 * What NSGC writes under a pregnancy or loss: the gestational age, and the
 * LMP for a pregnancy. Shown only while the person is one.
 */
function PregnancyFields({ individual, problemsOn }: { individual: Individual; problemsOn: ProblemsOn }) {
  const { setGestationalAge, setLmp, setFetalSexBy } = usePedigreeFields("setGestationalAge", "setLmp", "setFetalSexBy");
  const sexKnown = individual.sex === "male" || individual.sex === "female";
  return (
    <>
      <Field inline label="Gestational age" action="person.gestationalAge">
        <Input
          value={individual.gestationalAge ?? ""}
          aria-label="Gestational age"
          title="Written under the symbol (NSGC), e.g. 20 wk"
          onChange={e => setGestationalAge(individual.id, e.target.value)}
          className="h-7 text-xs"
          placeholder="e.g. 20 wk"
        />
      </Field>
      {individual.lifeStatus === "pregnancy" && (
        <Field inline label="LMP" action="person.lmp" {...problemsOn("lmp")}>
          <DateInput
            key={individual.id}
            value={individual.lmp ?? ""}
            label="Last menstrual period"
            about="Date of the mother's last menstrual period (the surrogate's, if one carries the pregnancy). Kept on the pregnancy and written under its symbol as LMP: date (NSGC)."
            onChange={lmp => setLmp(individual.id, lmp)}
          />
        </Field>
      )}
      {sexKnown && (
        <Field inline label="Sex found by">
          <OptionSelect<FetalSexMethod> action="person.fetalSexBy"
            label="Sex found by"
            none="Not recorded"
            value={individual.fetalSexBy}
            options={FETAL_SEX_METHOD_OPTIONS}
            onChange={v => setFetalSexBy(individual.id, v)}
          />
          {individual.fetalSexBy && <Hint>Written under the symbol: {individual.sex} by {FETAL_SEX_METHOD_OPTIONS.find(o => o.value === individual.fetalSexBy)!.short}.</Hint>}
        </Field>
      )}
    </>
  );
}

/** What is typed in the Group field as a group size: blank is none, "n" not known; undefined when it is neither nor a number of 2 or more. */
function parseGroupSize(text: string): GroupSize | null | undefined {
  const t = text.trim().toLowerCase();
  if (t === "") return null;
  if (t === "n") return "n";
  return /^\d+$/.test(t) && Number(t) >= 2 ? Number(t) : undefined;
}

/**
 * A group symbol (NSGC "multiple individuals"): the number of siblings this
 * person stands for, or "n". What is typed is kept while it is not yet a
 * size ("1" on the way to "12"), and saved once it is one.
 */
function GroupSizeInput({ individual }: { individual: Individual }) {
  const { setGroupSize } = usePedigreeFields("setGroupSize");
  const stored = individual.groupSize === undefined ? "" : String(individual.groupSize);
  const [text, setText] = useState(stored);
  const [was, setWas] = useState(stored);
  if (was !== stored) { setWas(stored); setText(stored); }
  const invalid = parseGroupSize(text) === undefined;
  return (
    <>
      <Input
        value={text}
        aria-label="Group size"
        title="This symbol stands for several siblings: their number inside it, or n when not known (NSGC)"
        onChange={e => {
          setText(e.target.value);
          const size = parseGroupSize(e.target.value);
          if (size !== undefined && size !== individual.groupSize && !(size === null && individual.groupSize === undefined)) {
            setGroupSize(individual.id, size ?? undefined);
          }
        }}
        onBlur={() => { if (invalid) setText(stored); }}
        className="h-7 text-xs"
        placeholder="Siblings: 3, or n"
      />
      {invalid && <ProblemMessage>A number of 2 or more, or n when not known.</ProblemMessage>}
    </>
  );
}

/** True when any of the folded fields is set for this person, so they show. */
/** Whether any of the body's folded fields (pregnancy, twins, karyotype, VSC, group) is set. */
function hasBodyDetails(pedigree: Pedigree, individual: Individual): boolean {
  return !!(individual.lifeStatus || individual.karyotype || individual.vsc || individual.groupSize !== undefined || twinSetOf(pedigree, individual.id));
}

/** Whether any of the family's folded fields (adoption, gender identity, donors, surrogates, social parents) is set. */
function hasFamilyDetails(pedigree: Pedigree, individual: Individual): boolean {
  return !!(individual.adopted || individual.genderIdentity || individual.reproductiveRole || individual.carriedBy || individual.socialParents?.length
    || pedigree.partnerships.some(p => p.donorConception && childrenOf(pedigree, p.id).includes(individual.id)));
}

/**
 * One line that opens a group of rarely set fields. Open, a group after the
 * first has a rule above it, so the two groups read as two.
 */
function FoldedDetails({ testId, open, onOpen, label, ruled, children }: { testId: string; open: boolean; onOpen: () => void; label: string; ruled?: boolean; children: ReactNode }) {
  if (open) return <div className={`space-y-2${ruled ? " border-t pt-2" : ""}`} data-testid={`${testId}-fields`}>{children}</div>;
  return (
    <button
      type="button"
      data-testid={testId}
      data-chrome=""
      onClick={onOpen}
      className="flex items-center gap-1 text-left text-xs text-gray-500 hover:text-black"
    >
      <ChevronRight size={12} className="shrink-0" />
      {label}
    </button>
  );
}

/**
 * Status when the pedigree defines any condition: only the
 * plain flags, affected or carrier with no condition recorded, since each
 * condition is recorded in "Conditions and tags". The Affected box sets the
 * flag itself, never the one condition as A and the more menu do, so the two
 * places never record the same thing. A plain carrier is only shown, to be
 * cleared, as the warning's fixes record it as a condition. Their warnings
 * ("condition-not-recorded") and one-click fixes sit here.
 */
function PlainStatusForm({ individual, problemsOn }: { individual: Individual; problemsOn: ProblemsOn }) {
  const { pedigree, updateIndividual, setCarrier, setPresymptomatic, setOnset } = usePedigreeFields("pedigree", "updateIndividual", "setCarrier", "setPresymptomatic", "setOnset");
  const affected = plainAffected(individual, pedigree);
  // With one condition, the flag beside that condition adds nothing (plainAffected),
  // so the box could not tick: it is disabled instead.
  const sole = soleCondition(pedigree);
  const covered = !affected && !!sole && !!individual.tags?.includes(sole.id);
  // The affected status's own onset while it is drawn: under the flag, or
  // with one condition, an onset recorded before #136 under that condition.
  const ownOnset = affected || (affectedControlOn(individual, pedigree) && !!individual.onset?.trim());
  return (
    <>
      <ProblemHighlight {...problemsOn("conditions")}>
        <div className="space-y-1" data-testid="plain-status">
          <ProblemHighlight {...problemsOn("affected")}>
            <CheckboxRow action="person.affected"
              name="plainAffected"
              label={<>Affected {CONDITION_NOT_RECORDED}</>}
              className={`flex items-center gap-2 ${covered ? "text-gray-400" : "cursor-pointer"}`}
              title={covered ? `Already affected with ${sole!.label}, the only condition` : undefined}
              checked={affected}
              disabled={covered}
              onChange={on => updateIndividual(individual.id, on
                ? { affected: true }
                // Only the flag: recorded conditions stay (#118).
                : resolvePlainAffected(individual, null, pedigree))}
            />
          </ProblemHighlight>
          {ownOnset && <OnsetInput value={individual.onset} onChange={v => setOnset(individual.id, null, v)} />}
          {plainCarrier(individual, pedigree) && (
            <CheckboxRow action="person.carrier" name="plainCarrier" label={<>Carrier {CONDITION_NOT_RECORDED}</>} checked onChange={() => setCarrier(individual.id, false)} />
          )}
        </div>
      </ProblemHighlight>
      <ProblemHighlight {...problemsOn("presymptomatic")}>
        <CheckboxRow action="person.presymptomatic"
          name="presymptomatic"
          label="Presymptomatic (vertical line)"
          title={PRESYMPTOMATIC_TITLE}
          checked={!!individual.presymptomatic}
          onChange={on => setPresymptomatic(individual.id, on)}
        />
      </ProblemHighlight>
    </>
  );
}

/** Age of onset of the affected status, under the Affected box. */
function OnsetInput({ value, onChange }: { value: string | undefined; onChange: (value: string) => void }) {
  return (
    <div className="flex items-center gap-2 pl-5" {...actionAttrs("person.onset")}>
      <span className="shrink-0">Age of onset</span>
      <Input
        value={value ?? ""}
        aria-label="Age of onset"
        onChange={e => onChange(e.target.value)}
        className="h-6 text-xs"
        placeholder="e.g. 45y, 40s, childhood"
      />
    </div>
  );
}
