# frontend/src/io/ — agent notes

Import and export, unit tested and run headlessly. Only the SVG exporters
(`svg/svgExporter.tsx`, `svg/ushape/render.tsx`) use React, to render the
chart components to markup.

## ped/ — PED file format

`importPed(text)` runs parse -> validate -> convert and never throws; all
problems come back as `issues` with a severity and a `ValidationIssueCode`.
Multiple families in one file become multiple pedigrees. Both the 6-column
PLINK layout and the headed R dialect (`id fid mid sex [aff]`, as read by
pedtools and kinship2) are read; "fid" is ambiguous between the two and is
resolved by column position. `exportPed` writes PLINK `FID IID PAT MAT SEX
PHENO` by default or the R dialect with `dialect: "r"`; the toolbar's Export
PED menu offers both. Sex codes 1/2/0 (M/F/U and the words are accepted on
import: `recogniseSex` in `converter.ts` is the one list, used by the
validator too), phenotype 1/2/0/-9/NA.

Rules that keep a bad file from importing as nonsense (#31):
- Every row must split into exactly as many cells as the header, or as the
  widest row when there is no header; anything else is a blocking
  `COLUMN_COUNT_MISMATCH`. Only a literal PLINK header allows trailing
  genotype cells. This is what catches a space-separated header over tab
  rows, and spaces inside IDs in a space-separated file. It deliberately
  does not reject mixed tabs and spaces between columns when every row still
  splits evenly (`edge_cases/mixed_whitespace.ped`).
- Parent IDs `0`, `NA` and an empty tab cell mean missing (`MISSING_PARENT_TOKENS`
  in `parser.ts`). Kept short on purpose: `-`, `.` or lowercase `na` may be
  real IDs.
- The one exception to the exact column count: a tab-separated row short only
  by trailing optional columns (`aff`, genotypes) is padded with empty cells
  (`ColumnMap.core`, #71), because text editors strip the trailing tab before
  an empty last cell. An empty `aff` cell is missing affection, no warning.
  Space-separated files get no padding: a short row there is a real error.
- One ID as father and as mother, in one row or across rows, is a blocking
  `PARENT_BOTH_SEXES`; it would otherwise become a self-partnership.
- kinship2 codes `affected` 0/1 (1 = affected), unlike PED 1/2. It is recoded
  only when the header uses kinship2's `dadid`/`momid` and no value is 2;
  pedtools-style headers keep PED coding.
- `SEX_MISMATCH` (female in PAT, male in MAT) is one warning per parent pair,
  not per child. It is cosmetic for us: defined people are drawn from their
  SEX column. It matters only for other PED readers, and our exporter always
  writes the male partner in PAT.
- The famid-or-aff guess for headerless 5-column files needs at least two
  rows; one row is always `id fid mid sex aff`.
- IDs in the file are not internal IDs (#66). `exportIds` in `exporter.ts`
  writes each person's canvas name (unique, never `0`/`NA`, spaces to `_`
  in PLINK), falls back to a non-UUID internal ID, then `ind1, ind2...`.
  Import sets `name` to the file's ID so the round trip keeps the labels.
- The converter invents `__phantom_*` IDs for the missing partner of a single
  parent (`isPhantomId`). They are never shown, not even as the dev-mode ID
  label.

Affection 0, -9, NA, a value not recognised and a missing column are all
PED's "missing" and import as affected status not known
(`Individual.affectedUnknown`, #287); export writes it back as 0
(`pedAffection`), and Phenopackets as `MISSING` both ways.

PED carries sex, parents and affected status only (a donor is written as
the genetic parent, which is right, #45), and a couple with no children has
no row at all.

## losses.ts: what a PED, Phenopackets or GA4GH pedigree export drops

`exportLosses(pedigree, format)` lists everything a PED (`"plink"`, `"r"`),
Phenopackets or GA4GH pedigree (`"ga4gh"`) file would drop or change, field
by field, and `lossLines` groups it into one line per person, couple or the
pedigree ("II-2, Mary: notes; age of onset "40s"). The toolbar shows the
lines before writing any of them, and "View PED as text" shows PED's. Every field of `Individual`,
`Partnership` and `Pedigree` has a rule per format (`"kept"`, `"internal"`
or a function giving the words), typed as `Record<keyof T, ...>`, so a new
field fails the type check until its rule is written. `__tests__/losses.test.ts`
holds the rules to the formats: it exports a pedigree with every field set
(and fails if one is not), imports the file, and requires every field that
does not come back unchanged to be named for that person, couple or
pedigree, and nothing that does come back to be named. Its own
`Record<keyof T, ...>` says how each field is compared ("affected" as
affected at all and affected with a condition not recorded, a reference to
someone through the file's IDs). A field added to the data model needs a
rule there too, and a fixture value.

Fields no format carries, so they are always named: notes, evaluations,
carrier status (plain and per condition), presymptomatic, consultand, family
history unknown, the onset of the plain affected status, hidden
descendants; childless marks and reasons, the layout choices `leftPartner`
and `drawnBeside`; and the pedigree's settings, positions, filters, chart
title and clinical details. PED and Phenopackets also never carry pregnancy
and loss status, adoption, assisted reproduction, twins, ended, donor
conception or couples with no children; GA4GH carries those through KIN
codes and extensions (see `ga4ghPedigree/` below). Not compared: ids (the file has its own), `sibOrder`
(read back from the file's order) and `placeholder`.

The side panel's Text tab (#218) edits a pedigree as PED text. It reads
with `parsePed` and `validatePedRows` but is not here: it edits a pedigree in
place with the store's own edits, which `io/` may not import
(`frontend/AGENTS.md`, "The Text tab"). `parsePed` returns `headed` and
`width` for it, so text with no header and fewer than six columns can be
refused while its first row is typed.

## phenopackets/ — GA4GH Phenopackets v2 family

Export writes a whole `Family` message; import reads a `Family` or a bare
`Pedigree` message. The pedigree's Person is PED with named fields
(`familyId`, `individualId`, `paternalId`, `maternalId`, `sex`,
`affectedStatus`), so the PED code is reused both ways, and each person's
`Phenopacket` adds what PED cannot hold.
- Import turns persons into `PedRow`s and calls `importPedRows` in
  `ped/index.ts`, so the PED validator's checks and the converter (names
  from the IDs, invented partner of a single parent, current notation)
  apply unchanged; then `readFamily` adds the phenopackets, matching
  `subject.id` to a person (a phenopacket about no one is a warning).
  The import dialog picks the format by content (`isPhenopacketsJson`): a
  PedEdit file has `pedigree` too, but with `individuals`. A parent `"0"`
  (the specification's founder), `""` or a field left out is missing, as
  protobuf JSON drops default values; so is a left-out `sex` (UNKNOWN_SEX)
  or `affectedStatus` (MISSING). Proto names (`individual_id`) and enum
  numbers are read too (`read.ts`). The enum numbers are not PED's codes:
  FEMALE is 1, MALE is 2. OTHER_SEX is drawn as unknown sex with a warning.
  Fields not read are listed in one info issue ("Not read from the family:
  phenopacket.interpretations, subject.taxonomy").
- Export (`exportPhenopackets`) writes `id`, `proband`, `relatives`,
  `consanguinousParents`, `pedigree` and `metaData`, enums as strings, with
  `exportIds` (R dialect, spaces kept) and the father role from
  `parentRoles`, so the IDs and who is the father are PED's. `proband` is
  required, so with no proband marked the first person is written there
  (and comes back marked; the warning says so). Each person's phenopacket
  has `subject` (`dateOfBirth`, `timeAtLastEncounter`, `vitalStatus`
  DECEASED with `timeOfDeath`, `sex`, `gender`); a pregnancy's or loss's
  gestational age is its `timeAtLastEncounter` (a `gestationalAge`), in
  place of an age, which is then named in the warning, `phenotypicFeatures` (the
  HPO terms, labelled with their code, since PedEdit has no labels) and a
  disease for every condition of the pedigree: affected with it (with its
  onset), or `excluded: true`. `metaData` (created, createdBy "PedEdit",
  phenopacketSchemaVersion "2.0", a resource per ontology prefix used) is
  written on the Family and on each phenopacket, where v2 requires it.
- Ages and dates (`time.ts`): an age, onset or partial date of death is
  written only in a form that reads back as the same text ("45y" P45Y,
  "6mo", "3 wk", "10d", "40s"
  an age range, "childhood" and other HPO onset words, a year or month of
  death an interval); anything else is named in the warning. "d. 72y" on
  someone deceased with no date of death is their `timeOfDeath`. Ages from
  other tools are read in any of these forms, and other durations too. The
  gestational age field is written as weeks and days ("20 wk", "20 wk 3d");
  any `gestationalAge` read, at the last encounter or at death, goes back
  into that field. Pregnancy and loss status itself has no field, so an
  imported gestational age is kept but not drawn until a status is set.
- Terms (`terms.ts`): a condition has no code in PedEdit, so it is written
  as `PEDEDIT:<tag id>` with its label; a disease from another tool becomes
  a condition whose tag id is the term id ("MONDO:0016419"), written back
  as that term. Colours come from the palette, as for a new condition.
  Gender identity is the SNOMED CT "Identifies as male / female / nonbinary
  gender" finding; another tool's gender term is matched by id, else by
  words in its label.
- Someone affected with a condition comes back affected through it, not the
  plain flag (the persons say AFFECTED). `consanguinousParents` marks the
  proband's parents consanguineous on import when the drawing does not show
  them related. The `ind1`, `ind2` that `exportIds` writes for someone with
  no name come back with no name, in a file whose `metaData.createdBy` is
  "PedEdit" (a person really named "ind3" is named in the warning).
- What it cannot carry: see `losses.ts` above. Carrier status and
  evaluations have no clean field (a `GenomicInterpretation` wants a gene or
  variant), nor do notes, tag colours and fills, or anything about couples.
  Test files: `test-data/phenopackets/`.

## ga4ghPedigree/ — the GA4GH Pedigree Standard (#297)

The standard is a conceptual model (people, and relationships coded with the
KIN ontology) whose one published concrete form is its FHIR R4
Implementation Guide (http://purl.org/ga4gh/pedigree-fhir-ig). Open Pedigree,
the CSIRO REDCap plugin and Kids First all exchange that form, so it is what
PedEdit reads and writes. The v1 proto schema
(GA4GH-Pedigree-Standard/pedigree#50) was still a draft pull request when
this was written; the Phenopackets form the standard's site links to is a
branch that no longer exists.
- The file is a document Bundle: the `Pedigree` Composition first (sections
  proband, reason, individuals, relationships, other, in that order; an
  empty one has an `emptyReason`), a Patient per person, a
  FamilyMemberHistory per relationship, a Condition per condition someone is
  affected with, an AffectedStatus Observation per person and an Observation
  per HPO term. A relationship's `patient` is one person, the
  `familymemberhistory-patient-record` extension the relative, and the KIN
  code says what the RELATIVE is to the patient (`kin.ts`): parents are
  written with the child as patient.
- References are `Patient/person-1`, ids `person-N`, `relationship-N` and
  so on; `fullUrl`s are fresh UUIDs. Open Pedigree resolves `Patient/<id>`
  and its own `urn:uuid:` ids, the REDCap plugin `fullUrl` and
  `Patient/<id>`, so this is the one form both read. The reader accepts a
  reference by `fullUrl`, `Type/id`, `#id` or the bare id.
- Each Patient carries the ID a PED export would give the person
  (`exportIds`, R dialect) as an identifier in the `PERSON_ID_SYSTEM`, so a
  file PedEdit wrote comes back with the same IDs, and the name as
  `name[0].text` only when there is one. A file from another tool: the PED
  ID is the name, else a resource id that is not a UUID, else `ind1`,
  `ind2`; someone with no name is named from a resource id that reads as
  one ("Mother" in the guide's trio), never from a UUID, which a later PED
  export would write as their ID.
- Import builds PED rows from the parent codes (genetic parents; when there
  are none, adoptive parents, and the child is adopted in) and calls
  `importPedRows`, as Phenopackets does, then adds what else the file says:
  names, dates, gender identity, the unborn extension (a pregnancy, or a
  miscarriage when also deceased; Open Pedigree's `deceasedString` names the
  loss), adoption, conditions with onsets, HPO terms, the proband (the proband
  section, else the Composition's subject), carriers, social parents, donors,
  couples with no children, consanguinity (only when the chart does not show
  it), separated couples and twins. The inverse codes (isBiologicalChildOf,
  hasBiologicalFather...) are read the other way round. Siblings,
  grandparents, cousins and the other extended relationships are implied and
  listed as not read, as are resource types and Patient fields not read.
- Biological sex is the Patient's administrative `gender`, as the guide maps
  it; gender identity is HL7's extension. Adoption is Open Pedigree's
  published `adopted` extension, since the guide has none. Losses are written
  unborn and deceased, so their kind comes back as a miscarriage (except from
  Open Pedigree's `deceasedString`, which is not valid FHIR and is never
  written). A donor of known sex is written as the children's biological
  father or mother and also as KIN's sperm or ovum donor, which is how
  `donorConception` and the "D" come back.
- Open Pedigree (aehrc.github.io/open-pedigree/editor) reads only the
  parent, partner and twin codes, takes the first Patient in the Bundle for
  the proband (it ignores the proband section), and refuses a pedigree in
  which anyone is joined to nobody. So the writer puts the proband's Patient
  first in the Bundle; the reader orders people by the individuals section
  (pedigree order). A donor also gets the parent code, and a separated
  couple the partner code before KIN's separated code (Open Pedigree's own
  separated codes, 048 and 049, are not in the released KIN). Names carry
  `given` and `family` as well as `text`, since Open Pedigree reads those
  first. What Open Pedigree still cannot take from PedEdit: a surrogate
  with no other relationship (the file is refused), a pedigree in separate
  parts (refused), gender identity, and a loss's kind (it reads deceased).
- What it cannot carry is in `losses.ts` under `ga4gh`: notes, evaluations,
  carrier status, ages as text, gestational age, the other pregnancy fields,
  the surrogate's "S", a second proband, consultand, proven zygosity, layout
  choices, settings and clinical details.
  Test files: `test-data/ga4gh-pedigree/`.

## json/ — native lossless format

`exportJson` / `importJson` wrap the `Pedigree` in a versioned envelope
(`JSON_FORMAT`, `JSON_VERSION`). Unknown fields are preserved, never dropped,
so newer files survive a round trip through an older editor. The format is
documented in `docs/pedigree-json-format.md` and `docs/pedigree-json-schema.json`;
update both when adding a field to `Individual`, `Partnership` or `Pedigree`.
The schema is hand-written, not generated. `json/__tests__/schemaDrift.test.ts`
parses `types.ts` with the TypeScript compiler API and fails when a property,
its optionality or a string-literal enum differs from the schema, and
`backend/api/tests.py` checks the Django validating serializers against the same
schema, field by field (type, enum, required, blank strings, minimums). So a
new field fails both test suites until types.ts, the schema and the serializer
agree. The importer has no field list of its own: `json/schemaCheck.ts`
imports the schema (it is in the bundle, about 19 kB, 5 kB gzipped) and walks
its `$defs` for `type`, `enum`, `required`, `minLength`, `minItems` and
`minimum`; `importer.ts` adds only the checks between fields (ids, cycles,
twins, `leftPartner` / `drawnBeside` naming a partner), which
`structure_errors` in `backend/api/serializers.py` mirrors. A field added to
the schema is checked by the importer with no code. `pattern` and `format`
are not checked by either side.

A pedigree opened by its link (`openPedigree` in `store/useAppStore.ts`)
never passes the importer. `repairShape` reads it leniently instead: a value
of the wrong type that the server's DRF coerced and stored as sent (in
pedigrees saved before #229) is read as DRF read it, so a stored
`"deceased": "false"` is false, not a truthy string.
Test corpus: `test-data/ped/` (simple, edge_cases, malformed, consanguineous,
large). `large/kinship2_sample.ped` is the kinship2 reference family. Tests are
in `io/__tests__/` (parser, validator, converter, exporter, roundtrip).

## share/ — read-only links (#40)

- `encode.ts`: a pedigree in a link, `/shared#data=<base64url>`, the
  JSON export's envelope (`format`, `version`, `title`, `pedigree`, no
  `exportedAt`) gzipped with `CompressionStream` and written base64url
  without padding. It is the one definition of the format: the server's
  `?data=` render endpoint (#38) and anything else that reads a link use
  the same. Decoding goes through `importJson`, so a link is checked as a
  file is; a bad link is "missing", "corrupt" (cut short, as chat apps do
  to long links) or "invalid", each with its own message on the page.
  About 0.4 KB for a family of five and 4.4 KB for House Targaryen (96).
  `__tests__/apiDoc.test.ts` holds the API docs' `?data=` example and
  JavaScript recipe to this encoder.

## render/: the server's render API (#38)

- `render.ts` is what the API does, as functions the tests call: SVG from
  PED, from PedEdit JSON, from a link's data (`decodeShareFragment`) and
  from a stored pedigree (`readStoredPedigree` and `restoreSavedLayout`,
  as the editor opens one), and PED to the pedigrees an import makes. Every
  figure is `exportSvg` with the options the export dialog passes
  (`chartTitle`, none when de-identified), so the server draws what the
  app exports; add a figure option here and in `_figure_options`
  (`backend/api/views.py`) together. The one addition is `credit`, a line
  `withCredit` puts in a band under the figure, which the server asks for
  on its GET calls only.
- The export dialog's "Image link" (`imageLink` in `share/encode.ts`) is a
  `render-svg?data=` link to the figure the dialog shows. De-identified it
  carries `deidentifyWhole` (`svg/deidentify.ts`): the whole pedigree, so
  the server collapses hidden branches itself (a drawn pedigree's group
  symbols are not data and do not survive JSON), with opaque ids, since PED
  IDs can be names, and `deidentified=true` so nothing more is dropped.
  `render/__tests__/cli.test.ts` checks the link draws the dialog's figure
  for every feature fixture.
- `png.ts` (#280): `json-png` draws the figure's SVG to PNG with resvg
  (`@resvg/resvg-js`, native, so kept out of the bundle and loaded from
  node_modules) and the Liberation Sans in `fonts/`, which the build copies
  to `dist-render/fonts/`; system fonts are never loaded, so a PNG is the
  same on every server.
- `cli.ts` is the program Django runs (`backend/api/render.py`): mode and
  options in argv, input on stdin, answer on stdout, exit 3 with
  `{error, issues}` for input refused. It never writes an error's message,
  which can quote the input, only its type and stack frames. It declares
  the few Node globals it uses itself: the app's tsconfig has no Node types.
- `frontend/vite.render.config.ts` bundles it, React and the layout engine
  included, into one file, `frontend/dist-render/render.mjs` (gitignored),
  as part of `npm -w frontend run build` (`build:render` alone). JSX goes
  through oxc with `development: false`, not the React plugin, which picks
  the development runtime when NODE_ENV is `test`. Nothing in the app
  imports `render/`, so it is not in the browser's bundle; knip knows
  `cli.ts` as an entry.
- `__tests__/cli.test.ts` builds the program with that config and checks
  its output is byte for byte `exportSvg`'s for the same pedigree in each
  mode.

## svg/ — figure export

- `svgExporter.tsx` draws everything from the scene (`buildScene`, #143,
  #146) by rendering `pedigree/chart/Chart.tsx` with `figure` (names always
  wrapped), the one mapping of a scene to the chart components, and takes
  the figure's size from `scene.bounds`. It adds only the title band and
  the key, worked out once per export. Nothing under `io/` imports
  React Flow (`sceneImports.test.ts`).
  It never calls the layout engine and imports only types from it (a test in
  `svgExporter.test.ts` holds it to that). What is drawn for each person
  (shape, fill, marks, lines of text) is the person's `glyph` (#144,
  `pedigree/personGlyph.ts`); `uShapeExporter.ts` gets the same glyph from
  `personGlyph` through its `glyphOf`. Anything the export needs that
  the scene lacks is added to it in `buildScene`, not
  worked out again here.
- `svgExporter.tsx`: standard layout as an SVG string, including the key
  (`exportKeyMarkup` in `pedigree/exportKey.tsx`, its rows from
  `keyRows(pedigree, "export")`, #148: Affected, Carrier, Deceased
  rows when present, then tags in use), in a `<g class="pedigree-key">`.
  The "Same person drawn more than once" row (#124) cannot be read off the
  pedigree: each exporter passes `{ duplicates }` from its own drawing
  (`scene.duplicates` here, `layout.duplicates` in the U-shape, which
  draws different copies), and the in-app legend uses `drawsDuplicates`.
  Tests find symbols by `<g transform="translate(..)">` followed by a shape,
  so the key group needs that class to stay out of their way. Shares geometry with the canvas via `pedigree/tags.ts` and the layout
  constants.
- The key's position (#241, #284, `keyPlacement.ts`): both exporters draw
  the figure without the key, as wide as the chart and title only, then
  `withKey` reads back the box of everything drawn (`drawnBoxes`, parsing
  the SVG with its transforms through `svgGeometry.ts`, so the U-shape's
  turned text is boxed where it lands), ends the figure the padding under
  the lowest thing drawn (the scene's bounds allow for more text under the
  lowest row than it may have), and puts the key at one of eight
  positions: a corner, the middle of the top or bottom, or a side. At the
  top or bottom its left or right edge is on the padding, or it is
  centred; over the key's width (plus half the padding either side) the
  drawn thing nearest that edge decides: the key goes against the edge
  when the gap holds it plus half the padding, otherwise the figure grows
  at that edge by the shortfall (a top key moves everything else down). A
  side key is centred on the chart's height and the same rule runs
  sideways, over its height (a left key moves everything else right). Only
  a clear run to the edge counts, never a pocket enclosed by lines. A key
  above or below a chart narrower than itself widens the figure away from
  its edge; the exporters draw the title for the final width (`withKey`'s
  `titleFor`), so it stays centred. With no `keyPosition`, Auto grows the
  figure's longer side least, then its area, so a wide chart keeps its key
  above or below and a tall one has it beside; it never picks the middle
  of the top or bottom, whose free space is between the chart's branches.
  Bottom left wins a tie; a top key that grows the figure (the key above
  the title) must save more than half the padding to win. A figure is
  never taller than with the old band under the chart.
  The key's group says its position (`data-key-position`, which the export
  dialog reads to show it) and its box (`data-box`, for
  `keyPlacementProblems`, run by `lintExport` and `lintUShape` as
  `key-collides`, and for the dialog's outline round the key). The dialog
  draws the file it will download as a thumbnail
  (`components/ExportThumbnail.tsx`, an `<img>` of a data URL so the
  figure's ids cannot clash with the page's), beside the options from
  `lg` up and above them on a phone; each corner of the picture and the
  middle of each edge is a button for the key. It redraws 150 ms after the last change. The standing choice is Settings, "Key position in
  exports" (`utils/keyPositionSetting.ts`, localStorage, per browser, Auto
  by default); a click on a square of the dialog's thumbnail overrides it for one export.
- One renderer (#139): `svgExporter.tsx` and the U-shape draw people,
  lines and text with the canvas's components (`pedigree/chart/`),
  rendered to markup with `renderToStaticMarkup` inside an `<svg>` root
  (React needs one for SVG children). Nothing under `io/` writes a symbol,
  mark or line of text as a string; a drawing change is made once, in
  `chart/`. The markup carries data-* attributes (`data-copy-number`,
  `data-twin-mark`, `data-childless`, `data-ended`...) that the lints and
  tests read; never person ids, which could be names after a PED import
  (the U-shape writes them only with `personIds`, for the editor's view).
  A server render nested in another server render clears the outer
  component's hook state, so a component that exports during its own
  render (the guides' `GuideFigure`, in the prerender) must use no hooks.
- `uShapeExporter.ts` — the public entry (`layoutUShape`,
  `exportUShapeSvg`): horseshoe layout for large families (partners,
  consanguinity, flat bottom, fan for small families). Plan in
  `claude/export_u_plan.md`. The code is in `ushape/` (#149): `tree.ts` builds the descendant tree of one founder
  couple (nodes, unions, joins; no positions), `layout.ts` is the bent
  coordinate system, the packing along the tracks and the public
  `UShapeLayout` (no SVG in it, so it could move beside the layout engine),
  `connectors.ts` draws the lines along the tracks (this geometry is the
  U-shape's own and stays so), `render.tsx` places each person (`PersonMarks`
  and `TextUnderSymbol`, turned along the track, the proband's "P" kept upright)
  and the consanguinity labels and assembles the figure, `constants.ts` has
  the shared sizes. No symbol or text under one is drawn in `ushape/`. `glyphOf` in `layout.ts` caches each person's glyph per
  pedigree object, so, as with `kinshipOf`, a test that changes a pedigree
  in place after laying it out must make a fresh object. Everything about a
  person turns with the track so "down" points outward, as in the FAME
  figure the U-shape follows (`claude/export_u_plan.md`, "Reference"): the
  outline whatever its shape (a square or diamond on a 45 degree stretch is
  drawn tilted, #171), fills, slashes, letters inside the symbol (the
  pregnancy "P", the role letters), the "?" and "*" marks, numbers (the group
  count too) and the text under the symbol: one group per person, turned as
  one. The exception is the proband's "P", turned back upright (`upright` on
  `PersonMarks`): the proband and consultand arrows are read as marks laid
  over the chart rather than part of the symbol, so the letter stays
  relative to the page. Twins (#11): `sortSibs` averages a set's order
  keys so members stay side by side, the root sibship is never split between
  the arms inside a set (`TNode.twinSet`), and the fork is a `diagonalPath`
  in track coordinates, since a straight chord between twins far apart along
  the U would cut across the tracks.
- U-shape consanguinity labels (#97, #109): one line along the double
  line, between the two symbols, on the inward side. The couple moves apart
  for it (`coupleGap`, joins through the packing, `joinGap` for a join
  across the centre), with room for each symbol's top corner turning in on
  a curve. Straight text on a curve is lifted by the sagitta of its half
  width; `build` keeps r0 large enough (`labelRadius`) that the lift stays
  under the dashed links along the track (`maxLabelSag`). It slides along
  the line to clear a dashed link that runs straight across the tracks;
  where none is clear it goes on a white backing and the link passes
  behind. `UShapeLayout.coupleLabels` has the placements. Checked by
  `uShapeLint.ts` (`lintUShape`, `lint.mjs --u-shape`), which parses the SVG
  with its group transforms and tests every line, arc, shape and text
  against each label box in the label's rotated frame; it relies on the
  `consanguinity-labels` group with one `<g transform>` per label.
- U-shape text beside a person (#293): someone drawn beside a partner has
  their text wrapped at the couple's spacing less 4px a side (`glyphOf`
  with `inCouple`), as the standard figure wraps at its slot, because the
  line of descent leaves the couple line halfway between them. The slot
  between siblings is still measured from the unwrapped text, and the ring
  gap from the lines as drawn. Text that a dashed link between two copies
  of someone, or a donor's or carrier's diagonal, crosses gets a white
  backing (`crossLines` in `render.tsx`; `renderConnectors` collects the
  diagonals), as a consanguinity label does. Those diagonals leave the
  symbol where the standard chart's do (`symbolExitPoint`, in track
  coordinates), at the lower corner on the child's side. `uShapeLint.ts`'s `text-crossed` checks
  each name and detail line (the `data-name-label` and `data-detail-label`
  groups, at the real cap height) against every line drawn.
- The U-shape's key is built from the people its layout places
  (`drawnSubset` of `layout.nodes`), since the U-shape leaves out anyone
  off the founder couple's line (#213): a row for someone left out would
  explain a symbol or line the figure does not draw.
- Names in both SVG exporters wrap like the canvas (`pedigree/labels.ts`,
  #68); `computeBounds` allows for the most lines any name takes. They wrap
  even when the pedigree's `canvasSettings.nameLabels` is "truncate": that
  setting is for the canvas, where hovering gives the full name.
- `canvasSettings.layoutWidth` (#82) does apply to exports: it is read inside
  `alignPedigreeByFamily`, so SVG, PNG, PDF and de-identification get the
  same layout as the canvas with no code here. The U-shape has its own
  layout and ignores it.
- To look at an export without the dialog: `__pededit.exportSvg()` in
  `eval.mjs` (`{ uShape: true }` for the U-shape) returns the SVG, and
  `node frontend/scripts/browser/shot.mjs FILE.svg` renders it to PNG. A
  scratch entry bundled with plain esbuild does not build: it needs the
  layout engine alias of `vite.config.ts` and `--jsx=automatic`.
- `exportLint.ts` (#72, #222) — the lint for the standard SVG export as a
  file. Everything about the drawing is checked once, on the scene, by
  `pedigree/renderLint.ts`; `lintExport` runs that on the scene the export
  draws (the canvas's, or a de-identified one with other text) and then
  `lintExportSvg`, which parses the file for what only the file shows:
  that it holds every symbol, line, dashed arc and line of text the scene
  draws, at its place (`missing-from-file`, `symbol-not-in-scene`, a smoke
  test against `sceneDrawing`), and how the export composed the figure
  (`title-collides` for the title in its own band, `key-collides` for the
  key against everything drawn,
  `outside-figure`). `lint.mjs` and `__pededit.checkExport()` leave out the
  render lint for a plain export, whose scene `check()` has already linted.
  It parses the SVG, so `pedigree/chart/Chart.tsx` must keep writing its
  group classes (`couple-lines`, `sibship-lines`, `assisted-lines`,
  `duplicate-arcs`, `symbols`, `labels`, `consanguinity-labels`), the
  exporter `chart-title` and `pedigree-key`, and the chart
  components their `data-childless`, `data-ended` and `data-twin-mark` on
  marks that join nobody. Sibship lines are read from their paths'
  "M x y L x y" runs, dashed arcs with `pathPoints`. The canvas title is a
  React Flow node added by the canvas, not part of the scene, so `lintScene` takes
  the title as an option and places it with the same `chartTitlePlace`
  (#188); `lint.mjs` and `__pededit.check()` pass the pedigree's title.
  `uShapeLint.ts` has its own `title-collides`: the U-shape draws the title
  in its own band above a margin that holds everything it draws, and no
  example, fixture or test data file has needed more (#188). It never writes ids into the SVG: symbols are
  matched to people by position, because an id can be a name after a PED
  import and must not leak from a de-identified export. The U-shape writes
  `data-id` / `data-dup-of` on each person's `<g>` only with
  `options.personIds`, which only the editor's U-shape view passes (#225).
- `pngExporter.ts` — rasterises the SVG via canvas at a chosen DPI (#18),
  taking the SVG's CSS pixels as 96 to the inch, so the printed size is the
  same at every DPI. `pngDpi.ts` writes the DPI into a pHYs chunk after
  IHDR (Chromium's `toBlob` writes none; any existing one is replaced), which is what Word and journal
  upload checks read. Past `MAX_CANVAS_SIDE` (16384, Safari's limit;
  Chromium accepts more) or `MAX_CANVAS_AREA` (64 Mpx) `pngSizeForDpi`
  lowers the DPI to fit and the file records the lowered DPI; the export
  dialog says so before download. To get the bytes in a page check,
  `await import("/src/io/svg/index.ts")` inside `eval.mjs` and return the
  blob as base64.
- Clinical key fields (#102, `Pedigree.clinicalDetails`) are drawn by
  `exportKeyMarkup` as "Label: value" text lines in a
  `<g class="clinical-details">` under the symbol rows, so every exporter
  (standard, U-shape, PNG, PDF) gets them with no code of its own. Text is
  wrapped by character count (`wrapText`), continuation lines take a fixed
  hanging indent because the bold label's real width is unknown.
- `pdfExporter.ts` — jsPDF + svg2pdf.js.
- `deidentify.ts` — an allowlist (#225): `INDIVIDUAL_FIELDS`,
  `PARTNERSHIP_FIELDS`, `EVALUATION_FIELDS` and `PEDIGREE_FIELDS` give every
  field of the type a rule (keep, drop, rewritten, or a `DeidentifyKeep`
  choice), typed as `Record<keyof T, ...>`, so a new field fails the type
  check until someone decides, and the copy is built from the rules, so a
  field the types do not name is dropped. It strips names, DOB and free-text age,
  blanks `chartTitle` and drops `clinicalDetails`
  entirely (reason and ancestry are free text that can name people); the export dialog also
  passes no title. Age ranges come from the DOB only: free text such as
  "3 mo" cannot be bucketed safely. The date of death (#103) is always
  dropped; with age ranges, someone deceased with both dates gets the range
  at death in `dob` ("d. 70s"), drawn as it is. The names become the pedigree numbers
  (`pedigreeNumbers`, #8), and the copy has `showNumbers` turned off so a
  numbered pedigree does not draw "II-3 II-3".
  Optional free text (#111) follows `options.deidentifyKeep`
  (`DeidentifyKeep` in `types.ts`, defaults `DEIDENTIFY_KEEP_DEFAULTS`, the
  maintainer's call on #111): evaluation detail, age of onset, a couple's
  childless reason (#225) and notes (#242) are dropped,
  the result marks with the documented "*", the consanguinity text (own and
  named, by turning `relationshipLabels` off on the copy), text tags and
  karyotypes (#112, a result like a genotype) are
  kept. A pregnancy's gestational age is always kept and its LMP, a date,
  always dropped. Dropping the marks drops the evaluations entirely. The coefficients
  of `showCoefficients` (#86) are always kept: they come from the structure
  the figure already shows, so with the consanguinity text dropped a double
  line still reads "φ = 1/16", and `deidentifiableText` asks
  `consanguinityWording`, not the whole label, whether there is text to offer. Everything is
  dropped from the data, not the drawing, so the key loses its rows with no
  code of its own (it lists tags in use, evaluation rows from what is left).
  The export dialog shows one checkbox per kind the drawn pedigree has
  (`deidentifiableText`); the choices are dialog state for the page session,
  like the de-identify box itself, and are never saved. "Include notes" is
  the exception: it is unticked again each time the dialog opens, since
  notes are the free text most likely to name someone, and ticking it shows
  a warning to check them. Kept notes are drawn as on the canvas (the copy
  keeps `showNotes` and `notesLength`); not kept, the copy turns
  `showNotes` off. The box is offered only while the notes are drawn on the
  canvas, and the "turn on Show notes on the chart" hint shows otherwise.
- The chart title (#20) is `options.title`, resolved by the caller with
  `chartTitle()` from `pedigree/labels.ts`. Its width is estimated
  (`titleWidth`); a title wider than the drawing widens the figure and the
  drawing is centred under it, in both exporters. It is a
  `<g class="chart-title">` outside the `labels` group, checked by the
  lints' `title-collides`.
- Someone drawn more than once has their text under every copy, as on the
  canvas. The copy number alone does not say who a copy is.
- Hidden descendants (#94): `deidentify` works on the drawn pedigree, so the
  generation numbers count only people who are drawn, and returns its copy
  through `asDrawn` so the collapsed-branch group symbols (#1) stay group
  symbols. They take no generation number and no name; the affected children
  drawn beside them are real people and are numbered. `exportSvg` and
  `exportUShapeSvg` start from `drawnPedigree()` the same way; CSV, PED and
  JSON export everyone. View filters (#4, "affected only") ride on the same
  path, so figure exports draw whatever the canvas shows with no export
  option of their own.
- Only the selected people (#215): the export dialog's tickbox passes the
  exporters `selectionPedigree()` (`pedigree/selectionSubset.ts`) in place of
  the pedigree. It is already a drawn pedigree (`drawnSubset` registers it
  like `asDrawn` does), so `exportSvg`, `exportUShapeSvg` and `deidentify`
  take it unchanged and need no option. The exporters never see the
  selection. The tickbox is off each time the dialog opens and is never
  saved.
- `types.ts` — `SvgExportOptions`.
- Snapshots (#69): `__tests__/svgSnapshots.test.ts` exports every example
  and every feature fixture (#140) as the standard SVG (normal and compact,
  fixtures also de-identified) and the U-shape, and compares each with a
  committed file in `__tests__/snapshots/` (numbers with four or more
  decimals rounded to two, then put in canonical form by
  `__tests__/canonicalSvg.ts`: attributes sorted, empty groups dropped, one
  element per line, so reordering attributes or wrapping nothing in a group
  changes no file). The lints check structure; this is what notices
  a change in how something looks. A refactoring must leave them alone. A
  change that is meant to move something: rerun with
  `npm -w frontend run test -- -u svgSnapshots`, look at old and new
  (`shot.mjs FILE.svg`), and say what changed in the commit message. Adding
  an example or fixture writes its files on the first local run; CI fails on
  a missing file, so commit them. The export must stay the same from one run
  to the next: no ids from counters that outlive a call, no dates, no
  `Math.random`.

## csv/ — tabular export

`exporter.ts` writes one row per individual with relationships and tags;
`COLUMNS` holds each column's header with the function for its cell.
`onset` (#93) lists ages of onset as
`Affected: 40s;Breast cancer: 45y` (tag labels, from `onsetsOf`). Tests
should not anchor on the line end, so a new column can go last.
`pedigree_number` (#8) follows it: the "II-3" the figure shows (whether or not
the figure shows numbers), blank for people hidden under a collapsed branch.
It is how the numbers link back to the ids. PED stays six columns (#31).
New columns go on the end so earlier positions never move: `consultand`
(#99, 1/0), `family_history_unknown` (#100, 1/0), `presymptomatic` (#101,
1/0), `evaluations` (#101, #114: as under the symbol in the pedigree's notation,
"BRCA1 c.5266dupC + *; echo -" or in 2008 "E1+ (BRCA1 c.5266dupC) *; E2-",
" *" after a documented one).
`gender_identity` (#26, `man` / `woman` / `nonbinary` or blank; blank for a
pregnancy or loss). The `sex` column stays biological sex and decides
father and mother. `dod` (#103), the date of death as stored ("2007",
"2007-03-14"), after the assisted reproduction columns (#45).
`carrier_of` (#115): the conditions the person carries, by
label like `tags`. The `carrier` column is 1 for any carrier,
condition recorded or not. `inbreeding_coefficient` (#86): the autosomal F
from the pedigree as a decimal ("0.0625"), 0 for someone whose parents are
unrelated or not recorded; always written, whatever the figure shows.
