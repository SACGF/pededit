# PedEdit pedigree JSON format

PedEdit can download any pedigree as a JSON file and import it again without loss. The same pedigree object is what the API stores, so a script can create a pedigree and get a link to it ("Creating a pedigree through the API" below). Unlike PED export (which drops names, notes, HPO terms and node positions by design), the JSON file contains every field of the data model, so it is the format to use when you want to keep a complete copy of a pedigree yourself or move it between PedEdit instances.

A machine-readable JSON Schema (draft 2020-12) for this format is in [`pedigree-json-schema.json`](pedigree-json-schema.json). The canonical TypeScript definition is the `Pedigree` interface in `layout-engine/src/types.ts`; the Django `JSONField` and the editor's in-memory store mirror it exactly.

## Envelope

A downloaded file is a single JSON object with five top-level keys.

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `format` | `"pededit-pedigree"` | yes | Identifies the file type. Any other value is rejected. |
| `version` | integer | yes | Envelope version. Currently `1`. Files with a newer version are imported with a warning; unknown fields are kept but not interpreted. |
| `exportedAt` | string | no | ISO 8601 timestamp of the export, e.g. `"2026-11-06T09:30:00.000Z"`. Informational only. |
| `title` | string | no | The pedigree's title at export time. Used as the default title on import. |
| `pedigree` | `Pedigree` | yes | The pedigree data, described below. |

For convenience the importer also accepts a bare `Pedigree` object (no envelope). It reports an informational issue in that case, and the title defaults to the file name.

## `Pedigree`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `individuals` | `Individual[]` | yes | All people in the pedigree, in any order. Ids must be unique. |
| `partnerships` | `Partnership[]` | yes | All unions. Ids must be unique among partnerships. |
| `parentOf` | `{ [partnershipId]: string[] }` | yes | Children of each partnership. Every key must be a partnership id and every value an array of individual ids. An individual may be a child of at most one partnership. Use `{}` when there are no children. |
| `siblingOrder` | `SiblingOrderSettings` | yes (defaulted) | How siblings are ordered on the canvas. If absent the importer applies `{ "mode": "insertion", "affectedFirst": false }` and reports a warning. |
| `pinnedPositions` | `{ [individualId]: { x: number, y: number } }` | no | Manual drag overrides in canvas pixels. Individuals not listed here use the automatic layout. |
| `canvasSettings` | `CanvasSettings` | no | Drag and snap settings. Absent means all defaults (nodes locked, no snapping). |
| `unlockedIndividuals` | `string[]` | no | Ids of individuals unlocked for dragging when `canvasSettings.nodesMoveable` is `false`. |
| `tags` | `Tag[]` | no | Tag definitions (conditions, sample status, genotypes) in display order. Individuals reference them by id. |
| `chartTitle` | string | no | Title drawn above the chart on the canvas and in SVG, PNG and PDF exports. Absent means the pedigree's name (the envelope `title`), unless that is still the default "Untitled pedigree"; an empty string means no title. De-identified exports never draw it. |
| `clinicalDetails` | `ClinicalDetails` | no | Clinical key fields: reason for referral, recorder, date, historian, ancestry. |
| `filters` | `ViewFilters` | no | View filters that simplify the drawing (canvas and SVG, PNG, PDF exports). JSON, PED and CSV still include everyone. Absent means no filter. |
| `relativesLeftOut` | boolean | no | Relatives were taken out of this copy for confidentiality (see `hidden` on a person), so the key says that not all relatives are shown. Absent means `false`. |

Any other property on the pedigree object is preserved as-is through import and export.

### `Tag`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Unique among the pedigree's tags. |
| `label` | string | yes | Full name shown in the legend and tag manager. |
| `color` | string | yes | CSS colour, normally `#rrggbb`. |
| `style` | `"quadrant"`, `"dot"` or `"text"` | yes | `quadrant` fills a sector of the symbol (NSGC multi-condition shading, sector taken from the tag's position among quadrant tags). `dot` draws a small coloured dot below the symbol. `text` draws short coloured text below the symbol. |
| `abbrev` | string | no | Short canvas text for `text` tags. Defaults to `label`. |
| `fill` | `"solid"`, `"horizontal"`, `"vertical"`, `"diagonal"`, `"crosshatch"`, `"dots"` or `"shade"` | no | How a `quadrant` tag fills its sector: solid in its colour, or a pattern in its colour on white (horizontal or vertical lines, diagonal hatching, cross-hatching, dots), or `shade`, a light tint of the colour (light grey for black). Absent means `"solid"`. Ignored for `dot` and `text` tags. |
| `carrierFill` | the values of `fill`, except `solid` | no | How a condition's carriers (`carrierTags`) fill its section, in its colour. Absent means chosen automatically: hatched when the condition is solid or shaded, otherwise its own pattern in a lighter tint. Never `solid`, which reads as affected. A chosen fill that would look the same as an affected section (this condition's or another's, after `tagFills`) is drawn in the lighter tint. Ignored for traits, `dot` and `text` tags. |

### `SiblingOrderSettings`

| Field | Type | Meaning |
| --- | --- | --- |
| `mode` | `"insertion"`, `"manual"` or `"birthDate"` | Which ordering rule applies within each sibship. |
| `affectedFirst` | boolean | When `true`, affected siblings are drawn before unaffected ones. |

### `ClinicalDetails`

What the NSGC nomenclature (2008, Fig. 1 instructions) asks a clinical pedigree's key to record besides the symbols. Every field is an optional string; absent or empty means not recorded. Filled fields are listed in the in-app legend and under the key in SVG, PNG and PDF exports. De-identified exports drop all of them.

| Field | Type | Meaning |
| --- | --- | --- |
| `referralReason` | string | Reason for taking the pedigree. |
| `recordedBy` | string | Who drew the pedigree. |
| `recordedOn` | string | Date of intake or last update. The editor writes ISO `YYYY-MM-DD`; other text is kept and shown as is. |
| `historian` | string | Who gave the family history. |
| `maternalAncestry` | string | Ancestry of the maternal side, relative to the proband. |
| `paternalAncestry` | string | Ancestry of the paternal side, relative to the proband. |

### `ViewFilters`

Global switches that simplify the drawing without changing the data. The canvas, legend, pedigree numbers and SVG, PNG and PDF exports draw the filtered pedigree; JSON, PED and CSV keep everyone. Each filter is off when absent.

| Field | Type | Meaning |
| --- | --- | --- |
| `affectedOnly` | boolean | Draw only affected people, carriers, people with a condition (quadrant) tag and the proband (and consultand), with every ancestor on their line of descent. Each drawn couple's other children are drawn as one symbol with their number inside (NSGC: a number inside a symbol means that many siblings); their partners and descendants are not drawn. Has no effect when nobody qualifies. |
| `affectedCondition` | string | With `affectedOnly`: the id of a condition tag. Only people affected with or carrying that condition (and the proband and consultand) start the filter. Ignored when it names no condition tag. |
| `bloodRelativesOnly` | boolean | Draw only the proband's blood relatives (their ancestors and everyone descended from those ancestors) and the partners of blood relatives. The families of people who married in (their parents, siblings and children by other partners) are not drawn. Uses the consultand when nobody is marked proband; has no effect when neither is. |
| `side` | `"maternal"` or `"paternal"` | Draw only one side of the proband's family: the proband, their mother's (or father's) blood relatives and those relatives' partners. The other parent is drawn, their family is not. Has no effect when the proband has no parents in the pedigree. |

With several filters on, only the people every one of them keeps are drawn.

### `CanvasSettings`

| Field | Type | Meaning |
| --- | --- | --- |
| `nodesMoveable` | boolean | When `true` every node is draggable without an individual unlock. |
| `snapToGrid` | boolean | Snap dragged nodes to a grid. |
| `snapGridSize` | number | Grid spacing in canvas pixels. |
| `nameLabels` | `"wrap"` or `"truncate"` | Optional. How a name too long for its slot is shown on the canvas: wrapped onto two lines, or cut to one line. Absent means `"wrap"`. Exports always wrap. |
| `layoutWidth` | `"minimal"` or `"relaxed"` | Optional. How wide the automatic layout may be: no wider than the widest generation, or up to two slots wider so children sit more directly under their parents. Absent means `"minimal"`. Applies to the canvas and to exports. |
| `showNumbers` | boolean | Optional. Draw each person's pedigree number (generation in Roman numerals, then place in the row, e.g. `"II-3"`) before their name, on the canvas and in figure exports. The numbers are computed from the layout, not stored. Absent means `false`. |
| `relationshipLabels` | boolean | Optional. Write the relationship (for example `"first cousins"`) above every consanguineous couple's double line that can be named and has no `consanguinityLabel` of its own, on the canvas and in figure exports. Absent means `false`. |
| `showCoefficients` | boolean | Optional. Draw the inbreeding coefficient under anyone whose parents are related (`"F = 1/16"`) and the kinship coefficient above a related couple's double line (`"φ = 1/16"`, after the relationship when that is written too: `"first cousins (φ = 1/16)"`), on the canvas and in figure exports. Both are computed from the whole pedigree, not stored, and written as a fraction up to a denominator of 64, otherwise to two significant figures. Absent means `false`. |
| `showNotes` | boolean | Optional. Draw each person's `notes` under their symbol, after the other text and before the pedigree number, wrapped to the slot width (in full unless `notesLength` is `"twoLines"`), on the canvas and in figure exports. De-identified exports never draw them. Absent means `true`. |
| `showLivingAges` | boolean | Optional. Draw the age of a living person in place of the year of birth, e.g. `"48y"`, or `"~48y"` when a year or month of birth leaves it a year out. Someone who could be under a year old keeps the year. Counted to `clinicalDetails.recordedOn` when that is a full date, otherwise to the day it is drawn. A free-text age still comes first. Absent means `false`. |
| `notesLength` | `"twoLines"` or `"full"` | Optional. How much of each person's notes `showNotes` draws. `"twoLines"`: cut at two lines with an ellipsis. `"full"`: every line, and a row moves down where the text above it would otherwise reach its symbols. Absent means `"full"`. |
| `symbolsShow` | `"gender"` or `"sex"` | Optional. What symbol shapes show. `"gender"`: someone with a recorded `genderIdentity` is drawn with that gender's symbol (square for a man, circle for a woman, diamond for non-binary) and their sex assigned at birth is written below it as AMAB, AFAB or UAAB (NSGC 2022). `"sex"`: everyone is drawn by biological sex. Absent means `"gender"`. Layout and genetics always use `sex`. |
| `notation` | `"nsgc2022"` or `"nsgc2008"` | Optional. Edition of the NSGC nomenclature drawn. `"nsgc2022"`: evaluation results are written as the detail then the result (`"BRCA1 c.5266dupC +"`). `"nsgc2008"`: the E notation (`"E+ (BRCA1 c.5266dupC)"`, numbered E1, E2 when there are several), and a carrier with no condition recorded is the centre dot instead of the dotted right half; an affected person with condition tags keeps a black centre (#115). Absent means `"nsgc2008"`, so pedigrees saved before the setting existed keep their look; new pedigrees, PED imports and the built-in examples are written with `"nsgc2022"`. |
| `tagFills` | `"color"` or `"monochrome"` | Optional. `"monochrome"` draws every tag in black, on the canvas and in figure exports, for print: each quadrant tag with a pattern, its own `fill` or, when that is solid, the first of diagonal, horizontal, dots, crosshatch, shade, vertical that no other quadrant tag has (cycling once all are taken). Absent means `"color"`. |

## `Individual`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Unique within the pedigree. Any non-empty string; the editor generates UUIDs. |
| `sex` | `"male"`, `"female"` or `"unknown"` | yes | Biological sex (sex assigned at birth), drawn as square, circle or diamond unless a gender identity is drawn instead. Layout, kinship and PED export always use it. |
| `genderIdentity` | `"man"`, `"woman"` or `"nonbinary"` | no | Gender identity (NSGC 2022); `"nonbinary"` covers non-binary and gender diverse. Changes only the symbol drawn, when `CanvasSettings.symbolsShow` is `"gender"` (the default). Ignored for pregnancies and losses. |
| `affected` | boolean | yes | Filled symbol when `true`. |
| `affectedUnknown` | boolean | no | Affected status not known: a "?" inside the symbol, PED affection `0` and Phenopackets `MISSING`. Ignored while the person is affected. Absent means known (affected or unaffected, from `affected`). |
| `sibOrder` | number | yes | 0-indexed position within the sibling group (or among founders). |
| `deceased` | boolean | no | Diagonal slash through the symbol. Alone it means deceased, date of death unknown. |
| `carrier` | boolean | no | Carrier with no condition recorded: the centre dot (`nsgc2008`) or the right half of the symbol dotted (`nsgc2022`). A carrier of a named condition is listed in `carrierTags` instead. |
| `presymptomatic` | boolean | no | Asymptomatic or presymptomatic carrier (NSGC 2008 Fig. 4): clinically unaffected now but may develop the condition, a vertical line through the symbol. The editor offers it as one carrier status with `carrier`, so it never sets both. Not drawn on an affected symbol. |
| `evaluations` | array of objects | no | Evaluations and test results (NSGC 2008 Fig. 4), one line each under the symbol: the detail then `+`, `-` or `u` for the result, e.g. "BRCA1 c.5266dupC +" (NSGC 2022). With `canvasSettings.notation` `"nsgc2008"`: `E`, the result, then the detail in parentheses, "E+ (BRCA1 c.5266dupC)", numbered E1, E2 when there are several. Each object has `result` (`"positive"`, `"negative"` or `"uninformative"`, absent for no result yet), `detail` (string) and `documented` (boolean: a "*" at the symbol's lower right). |
| `proband` | boolean | no | Proband arrow, with a "P" at its tail (NSGC). Normally exactly one individual. |
| `consultand` | boolean | no | Consultand arrow, without the "P" (NSGC): the person seeking counselling, who may be unaffected. Someone who is also the proband is drawn as the proband. |
| `familyHistoryUnknown` | boolean | no | Family history not known (NSGC): a "?" above the symbol. |
| `lifeStatus` | `"pregnancy"`, `"miscarriage"`, `"termination"`, `"stillbirth"` or `"ectopic"` | no | Pregnancy or pregnancy loss, drawn with the NSGC symbols (P inside the symbol, a small triangle for miscarriage, termination and ectopic, SB for stillbirth). Absent means born. Such an individual cannot have partners or children. |
| `gestationalAge` | string | no | Gestational age of a pregnancy or pregnancy loss, free text such as `"20 wk"` or `"< 10 wk"`, written under the symbol (NSGC): under "SB" for a stillbirth. Drawn only while `lifeStatus` is set. PED has no field for it. |
| `fetalSexBy` | `"ultrasound"`, `"cfdna"` or `"karyotype"` | no | How the sex of a pregnancy or loss was found, written with the sex under the symbol: `"female by US"`, `"male by cfDNA"`, `"female by karyotype"` (NSGC 2022). Drawn only while `lifeStatus` is set and `sex` is male or female. |
| `lmp` | string | no | Date of the mother's (or surrogate's) last menstrual period, kept on the pregnancy, `YYYY-MM-DD`, written under the symbol as `"LMP: 2026-07-01"` (NSGC). Drawn only while `lifeStatus` is `"pregnancy"`. De-identified exports leave it out. |
| `karyotype` | string | no | Karyotype when known, ISCN text such as `"47,XY,+21"`, written under the symbol (NSGC) after the age and sex assigned at birth and before the evaluations, broken after a comma when it needs two lines. De-identified exports keep it unless "Include karyotypes" is unticked. |
| `vsc` | boolean | no | A variation in sex characteristics (intersex, NSGC 2022), written as `"VSC"` under the symbol after the sex assigned at birth. The symbol shows gender identity as for anyone; genetics uses `sex`. PED and Phenopackets have no field for it. |
| `groupSize` | integer of 2 or more, or `"n"` | no | This person stands for several siblings (NSGC "multiple individuals"): their number is drawn inside the symbol, or `n` when the number is not known. NSGC groups only unaffected siblings with no partners or children of their own, and the editor warns otherwise. Kinship, layout and PED treat the group as one person; PED and Phenopackets name the number as lost. |
| `adopted` | `"in"` or `"out"` | no | Adoption brackets round the symbol (NSGC). `in` is adopted into the family shown, drawn with a dashed line to the adoptive parents in `parentOf`; `out` is a biological child placed for adoption, drawn with a solid line to the biological parents. PED has no field for this, so the PED export drops it and warns. |
| `reproductiveRole` | `"donor"` or `"surrogate"` | no | Assisted reproduction (NSGC 2008 Fig. 3): `donor` draws a D inside the symbol (sperm or egg donor), `surrogate` an S (a woman who carried a pregnancy she is not the genetic mother of). A woman who is both egg donor and carrier is a donor. |
| `carriedBy` | string | no | Id of the woman who carried this pregnancy when she is not its genetic mother: a surrogate, or the mother of a child conceived with a donor egg. Drawn as a solid line from her to the child (a pregnancy is a biological relationship). Not a parent: kinship and PED use the genetic parents in `parentOf`. |
| `socialParents` | string[] | no | Ids of parents who are not the child's genetic parents, such as the intended father when donor sperm is used. Drawn as a dashed line of descent. Not parents for kinship or PED. PED has no field for these three, so the PED export drops them and warns. |
| `name` | string | no | Display name shown under the symbol. |
| `dob` | string | no | Date of birth as an ISO date, `YYYY-MM-DD`. A bare year (`"1935"`) is drawn as the year too. |
| `dod` | string | no | Date of death: `YYYY-MM-DD`, or `YYYY-MM` or `YYYY` when only part is known. Only drawn when `deceased` is `true` (the editor sets both together). Under the symbol it is the age at death, `"d. 72y"`, when both dates are full, otherwise the year, `"d. 2007"` (under `"b. 1935"` when the year of birth is known). The free-text `age` wins over both. De-identified exports leave it out. |
| `age` | string | no | The individual's age as free text, such as `"50s"`, `"d. 72"` or `"34 y"`, for an approximate age or one known without a date. Shown under the symbol in place of the date of birth, cut to one line. Not an age of onset. De-identified exports leave it out. |
| `ageEnteredOn` | string | no | The date `age` was typed or last changed, `YYYY-MM-DD`, set by the editor. The key says when the ages of living people were entered. Absent when not known. De-identified exports leave it out. |
| `notes` | string | no | Free-text clinical notes. Drawn under the symbol unless `canvasSettings.showNotes` is `false`. |
| `hpoTerms` | string[] | no | HPO term codes, e.g. `["HP:0001250"]`. |
| `tags` | string[] | no | Ids of tags from `Pedigree.tags` applied to this individual. A `quadrant` (condition) tag here means affected with that condition. |
| `carrierTags` | string[] | no | Ids of `quadrant` (condition) tags this individual is a carrier of. The condition's sector is drawn with its carrier pattern (hatched for a solid condition, a light shade for a patterned one) and keyed "Cystic fibrosis carrier". A tag is in `tags` or `carrierTags`, not both; in both it counts as affected. Ids of other tag styles are ignored. |
| `onset` | string | no | Age of onset of the affected status, free text such as `"45y"`, `"40s"` or `"childhood"`. Ignored unless `affected` is `true`. |
| `tagOnset` | object | no | Age of onset per condition: keys are ids of `quadrant` tags in this individual's `tags`, values are free text as for `onset`. Entries for other tags are ignored. |
| `hidden` | boolean | no | This person, everyone below them and partners who only married in there are left out of the drawing and figure exports, for confidentiality. Nothing is removed from the data. The key then says that not all relatives are shown. |
| `descendantsHidden` | boolean | no | Everyone below this individual is left out of the drawing and the exports, as are partners who married into that branch only. Nothing is removed from the data; clearing the flag shows them again. |
| `placeholder` | boolean | no | Made automatically as the second parent of a child given only one. While nothing else is recorded about them, PedEdit removes them with their couple line when the couple's last child is moved, detached or deleted. Setting their sex clears the flag. |

Optional fields may be omitted or set to `null`; both are treated as absent. Any other property on an individual is preserved as-is, so a newer PedEdit (or another tool) can add fields without older versions discarding them.

## `Partnership`

Children attach to a partnership, not to a parent. A single parent is modelled by partnering them with an `unknown`-sex individual.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Unique within the pedigree. |
| `individual1` | string | yes | Id of one partner. Must exist in `individuals`. |
| `individual2` | string | yes | Id of the other partner. Must exist and differ from `individual1`. |
| `consanguineous` | boolean | no | Draw a double line between the partners. |
| `consanguinityLabel` | string | no | Text written above the double line, for example `"third cousins"`: the degree of relationship when the drawing does not show it (NSGC). Drawn only when the line is double. |
| `childless` | `"infertility"` or `"byChoice"` | no | Childless couple mark under the couple line (NSGC): a short vertical ending in two bars for infertility, one bar for no children by choice. Only meaningful when the partnership has no children in `parentOf`; the editor clears it when a child is added. |
| `childlessReason` | string | no | Optional reason drawn under the mark, for example `"vasectomy"`. |
| `twins` | `TwinSet[]` | no | Twin sets (twins, triplets, ...) among this partnership's children. PED has no field for this, so the PED export drops it and warns. |
| `ended` | boolean | no | The relationship no longer exists (separated, divorced). Drawn as two short diagonal strokes across the couple line (NSGC). Absent means `false`. |
| `leftPartner` | string | no | The id of the partner drawn on the left of this couple, `individual1` or `individual2`. Partner order is a free choice under NSGC 2022. Absent means the layout chooses (kinship2: the man on the left, unless placing someone with several partners needs otherwise). Set by "Swap sides"; never pins anyone. |
| `drawnBeside` | string | no | The id of the partner this couple is drawn beside, `individual1` or `individual2`. A family with a loop (cousins who marry, two people who each have children with the same two partners) cannot be drawn with everyone once: each couple is drawn where one partner is placed, and the other partner is drawn again there, joined to their other symbol by a dashed arc. This says which partner the couple goes with, so it chooses who is drawn twice. Ignored where the couple can only be drawn in one place (a partner who married in has no place of their own). Absent means the layout chooses. Set by "Draw this couple beside", together with `leftPartner`; never pins anyone. |
| `donorConception` | boolean | no | The children were conceived with a donated sperm or egg (NSGC 2008 Fig. 3). The partners are the children's genetic parents, and kinship and PED treat them as such, but they are not a couple: no couple line is drawn, and a line runs from each of them to the children instead. Absent means `false`. |

Any other property on a partnership is preserved as-is.

### `TwinSet`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `members` | string[] | yes | At least two ids, all children of the partnership in `parentOf`, each in at most one set. The layout keeps them side by side in this order. |
| `zygosity` | `"monozygotic"`, `"dizygotic"` or `"unknown"` | yes | Drawn as a shared fork from the sibship bar, with a bar across the fork for monozygotic and a `?` for unknown. Monozygotic members must have the same sex; the editor changes the sex of all of them together. |
| `proven` | `true` | no | The zygosity has been proven (by DNA testing): an asterisk by the fork. Ignored for `"unknown"`. Absent means not proven. |

## Creating a pedigree through the API

A script or an AI assistant can create a pedigree without an account or the editor: post the JSON, get an id back, and open `https://pededit.com/p/<id>`. The layout is computed in the browser when the link is opened, so nothing about positions has to be sent.

| Call | What it does |
| --- | --- |
| `POST /api/pedigrees/` | Create. Body `{ "title": string, "data": Pedigree }`; `title` is optional (it is the pedigree's name, and the chart title unless `chartTitle` is set). Answers `201` with `id`, `title`, `data`, `owner`, `created` and `updated`. `owner` is `"you"` when it is saved to the account that asked, `"other"` when to another account, and `null` when to none. |
| `GET /api/pedigrees/<id>/` | Read it back, in the same shape. |
| `PATCH /api/pedigrees/<id>/` | Update. Send `title`, `data` or both; `data` replaces the whole pedigree. `PUT` needs both. |
| `DELETE /api/pedigrees/<id>/` | Delete it. Answers `204`. A pedigree saved to an account can only be deleted by that account (`403` otherwise). |

The API takes the bare `Pedigree` object under `data`, not the envelope of a downloaded file: sending `format`, `version` and `pedigree` there is refused as missing `individuals`.

Sent with no `Authorization` header, the pedigree is anonymous; with one, it is saved to that account, which lists it. Either way its id is the key: anyone who has the link can open and change it, and it cannot be found without the link. Anyone with the link can delete an anonymous pedigree; only its account can delete a saved one. Give the link to the person the pedigree is for, and treat it as you would the pedigree itself. Family histories are health information, so leave names and dates of birth out of what a script sends unless they are needed; people can be named in the editor afterwards.

### What a minimal pedigree needs

- `individuals`: each with `id`, `sex` and `affected`. Everything else is optional, `sibOrder` included: siblings are drawn in the order of their `parentOf` list.
- `partnerships`: each with `id`, `individual1` and `individual2`. A person with one known parent needs a partnership too, with a second `"unknown"`-sex individual as the other parent.
- `parentOf`: the children of each partnership, `{}` when there are none.
- `canvasSettings` with `"notation": "nsgc2022"`, to draw the current NSGC style. A pedigree with no `notation` is drawn in the 2008 style, as pedigrees saved before the setting existed are. `canvasSettings` needs `nodesMoveable`, `snapToGrid` and `snapGridSize` whenever it is sent.

Positions, pedigree numbers, kinship and the legend are computed. `siblingOrder` and the other settings take their defaults.

### Example

The family of the worked example below, without the envelope:

```sh
curl -X POST https://pededit.com/api/pedigrees/ \
  -H 'Content-Type: application/json' \
  -d '{
  "title": "Example family",
  "data": {
    "individuals": [
      { "id": "i1", "sex": "male", "affected": false },
      { "id": "i2", "sex": "female", "affected": false },
      { "id": "i3", "sex": "female", "affected": true, "proband": true },
      { "id": "i4", "sex": "male", "affected": false, "deceased": true }
    ],
    "partnerships": [
      { "id": "p1", "individual1": "i1", "individual2": "i2" }
    ],
    "parentOf": { "p1": ["i3", "i4"] },
    "canvasSettings": { "nodesMoveable": false, "snapToGrid": false, "snapGridSize": 5, "notation": "nsgc2022" }
  }
}
'
```

The answer starts `{"id":"3f0c...","title":"Example family",...}`, and the pedigree is then at `https://pededit.com/p/3f0c...`.

### What is refused

A create answers `400` with the reasons under `data` when:

- a required field is missing or a field has an unknown value or a type that cannot be read. The reasons are nested as the document is: `{"data": {"individuals": {"2": {"sex": ["\"m\" is not a valid choice."]}}}}`.
- a field has the wrong type, even one that could be read as the right one: `"affected": "yes"`, `"sibOrder": "1"`, `"name": 5`. Each reason starts with its path: `{"data": ["individuals[0].affected: must be a boolean"]}`.
- the parts do not fit together: the errors listed under "Validation on import" below (a partnership naming someone who does not exist, a `leftPartner` or `drawnBeside` that is not one of the couple, a `parentOf` key that is not a partnership, a child of two partnerships, circular ancestry, duplicate ids). Each reason starts with its path: `{"data": ["partnerships[0].individual2: partnership 'p1' refers to unknown individual 'i9'"]}`.

Fix the JSON and post it again. Strings may be blank except the ids of individuals, partnerships and tags. An update is refused only for a missing field, an unknown value or a type that cannot be read, so that the editor's auto-save is never turned away: a value of the wrong type is stored as it was read (`"yes"` as `true`), and parts that do not fit together are stored as sent.

### Rate limits

Creating pedigrees without an account is limited per client address, to 20 a minute and 500 a day on pededit.com (`anon_create_burst` and `anon_create_sustained`; a self-hosted copy sets its own). Over the limit the answer is `429` with a `Retry-After` header in seconds. Reading, updating and deleting are not limited.

## Drawing a pedigree and importing PED through the API

The server draws a pedigree as the editor's SVG export does, with the same code, so a pipeline can make figures without a browser and a web page can show one as an image. It also reads PED files as the editor's import does.

| Call | What it does |
| --- | --- |
| `GET /api/pedigrees/<id>/svg/` | The figure of a stored pedigree. Who can get it is who can `GET /api/pedigrees/<id>/`: anyone with the link. Answers `Cache-Control: private, no-cache` and an `ETag`, so a page that shows it always shows the latest version and a request with `If-None-Match` is answered `304` while the pedigree is unchanged. |
| `GET /api/pedigrees/render-svg/?data=<data>` | The figure of the pedigree in `data`, the part of a read-only link after `#data=` (below). Nothing is stored. The same URL always draws the same figure, so it is answered with `Cache-Control: public, max-age=86400`. |
| `POST /api/pedigrees/render-svg/` | The figure of the pedigree in the body: PED text, or PedEdit JSON (a downloaded file's envelope or a bare `Pedigree`) sent as `Content-Type: application/json`. Nothing is stored. A PED file's first family is drawn unless `?family=<FID>` names another, and `?title=` sets the chart title (PED has none; for JSON it replaces the file's). |
| `POST /api/pedigrees/from-ped/` | A PED file in the body, and one pedigree created for each family in it, by the rules of `POST /api/pedigrees/`: anonymous without an `Authorization` header, the signed-in user's with one. Answers `201` with `[{"id", "title", "family"}]`; each is then at `https://pededit.com/p/<id>`. Titles are `?title=` (default `Imported pedigree`), with the family ID in brackets when the file has several, as the editor's import names them. A family the API refuses (see "What is refused") creates nothing at all. |

The SVG calls take these query parameters, as the editor's export dialog offers them:

- `deidentify=true`: names, dates, ages, notes and the chart title left out, and people labelled by pedigree number (I-1, II-3), with the export dialog's defaults for what else is dropped.
- `deidentified=true`: the pedigree sent is de-identified already, as in the editor's image link: drawn as a de-identified figure (no title, names in regular weight) with nothing more left out.
- `compact=true`: rows and people closer together.
- `keyPosition=top-left`, `top`, `top-right`, `left`, `right`, `bottom-left`, `bottom` or `bottom-right`: where the key goes, a corner or the middle of an edge. Left out, the position that makes the figure grow least.
- `dateOrder=dmy`, `mdy` or `ymd`: how dates are written, "16/11/2026", "11/16/2026" or "2026-11-16". Default `ymd`. The editor's image link carries its own setting.
- `uShape=true`: the U shape, for a very wide family: one founding couple and their descendants, bent around a U. A pedigree with no couple with descendants is drawn as an empty figure. `compact` has no effect on it.
- `uShapePartners=false`: with `uShape`, the descendants by blood only, without the partners who married in.

The figures the two `GET` calls serve end with a small grey line, "Hosted on pededit.com", in a band added under the drawing: those are the figures that end up in other people's pages, in exchange for drawing them. The editor's exports and `POST render-svg` have no such line.

A PED file is read as the editor reads it ("PED import" in the editor; the 6-column PLINK layout and the headed R layout). A file with errors is answered `400` with `{"detail": ..., "issues": [{"severity", "code", "message", "lines"}]}`; refused JSON has `path` in place of `lines`.

### The `data` parameter

The editor's Export dialog (SVG, PNG or PDF) gives the link for the figure it shows, under "Image link"; de-identified there, the link carries the de-identified pedigree, with `deidentified=true`.

`data` is the format of a read-only link (`https://pededit.com/shared#data=<data>`): the JSON envelope of a downloaded file (`format`, `version`, `title`, `pedigree`; `exportedAt` may be left out), gzipped and written in base64url without `=` padding. So the part of a read-only link after `#data=` can be pasted after `?data=` as it is. The pedigree in it is checked as an imported file is ("Validation on import" below), which is stricter than the create call: every person needs `sibOrder`. The same holds for JSON posted to `render-svg`.

In a browser or Node 18 and later:

```js
async function pededitData(pedigree, title) {
  const json = JSON.stringify({ format: "pededit-pedigree", version: 1, title, pedigree });
  const gzipped = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(gzipped).arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
```

In Python:

```python
import base64, gzip, json

envelope = {"format": "pededit-pedigree", "version": 1, "title": title, "pedigree": pedigree}
data = base64.urlsafe_b64encode(gzip.compress(json.dumps(envelope).encode())).decode().rstrip("=")
```

The family of the worked example below, titled `Example family`, is drawn by:

```
https://pededit.com/api/pedigrees/render-svg/?data=H4sIAAAAAAAAA5VSTWsbMRD9K-adZZDWDrQ69yuBkEByKz7Iq1l76O5ISLKxa_a_F7m2N4HS0otgxPDevI8TupAGV2ARyZPnMo_keZOIoLCnlDkIrFEoXHqCxeeDG2JPs84N3B-hcNu3J7B43rPfuT7Dfj-BPSzYQCHTARaD6yuu6zpqC3nYzvWZFDKvn5KnBKsVxA2V6CFsBaO6gjQ3kI7-B-bRpXqlD2tYmI93zVwv5mb5BnnxN-SSdqQQU1g7uY3veLYxvFIaqmB8e7Zaa9PcaawmguU_9XtqyWX6A4FRkFAow-ITk5-xzFg6J-0R40ohulSEUt5yfON4rI5PWZhrCNNX89vSCwRJeepqftFUFWdHeFkl1Et6ls3lmhOG4KurLJlSqd2Y1HzhlMtF0qgQWYT8c8hc9_K5Hov6HmDNB61whG2WehwVWid7l1-oFJbNeVOCp_wY9uTWtXXXfMXF1_A18WSUuFjnF_5JsI0eFXbSh_YH-ft3Xazcq3H8BTWJQwrwAgAA
```

and the same `data` after `https://pededit.com/shared#data=` opens it read-only in the editor. A family of five takes about 0.4 KB and one of a hundred about 4.5 KB. pededit.com takes URLs up to about 8 KB; post the JSON to `render-svg` for a pedigree larger than that.

Unlike a read-only link, where the pedigree is after `#` and never leaves the browser, `?data=` is sent to the server, so the whole pedigree is in the address the server's request logs keep (14 days on pededit.com), and in the logs and caches of anything between. Post the JSON to `render-svg` instead to keep it out of them ("Showing a pedigree in a web page" below), and leave names and dates out of a pedigree drawn this way.

### Showing a pedigree in a web page

The guide [Putting a pedigree in a web page](https://pededit.com/guides/pedigree-in-a-web-page) shows both ways for people who are not programmers.

A page on any site can post a pedigree to `render-svg` and show the figure, so the pedigree never goes in a URL. Paste a downloaded PedEdit file's JSON in for `pedigree`:

```html
<div id="pedigree"></div>
<script>
  const pedigree = { /* a downloaded PedEdit file */ };
  fetch("https://pededit.com/api/pedigrees/render-svg/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(pedigree),
  })
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((svg) => {
      const img = new Image();
      img.src = URL.createObjectURL(svg);
      document.getElementById("pedigree").append(img);
    });
</script>
```

For PED, send the text as the body with `"Content-Type": "text/plain"`. The figure goes in an `<img>`, so nothing in it can run as script on the page. Three things to know:

- The pedigree is in the page, for anyone who views its source to read: leave names and dates out, or add `?deidentify=true` to the URL.
- The figure is drawn again on every visit and counts against the per-address rate limit ("Errors and limits"). For a page many people visit, download the SVG once from the editor and put it on the page as a plain image.
- It needs JavaScript, so it does not work in a Markdown file, most wikis or an email. Use `GET ?data=` there.

`render-svg` answers pages on any site (CORS); the rest of the API answers only the site's own pages.

### Published images

A signed-in user can publish the figure of a pedigree saved to their account, or to no account, at a short link, as the editor's export dialog does with "Publish image". Each user has at most one image of a pedigree, which publishing again redraws at the same link; on an anonymous pedigree, everyone who publishes it has their own. Every call needs the `Authorization` header, and `PUT` answers `403` for a pedigree saved to another account.

| Call | What it does |
| --- | --- |
| `GET /api/pedigrees/<id>/image/` | Your published image of it: `{"url", "format", "dpi", "options", "bytes", "updated"}`, or `404` when there is none. |
| `PUT /api/pedigrees/<id>/image/` | Draw and publish. The JSON body has `pedigree` (PedEdit JSON, the envelope or a bare `Pedigree`), `format` (`svg` or `png`), and may have `dpi` for PNG (96, 150, 300 or 600; default 300, lowered for a figure over 25 megapixels), `title`, `deidentified`, `compact`, `keyPosition`, `dateOrder`, `uShape` and `uShapePartners` (as the query parameters above, as JSON booleans). Without `deidentified` it needs `"identifiedConsent": true`, saying the family agreed to a public image with their names, or it answers `400`. The server draws the pedigree sent, never an image sent, and keeps nothing of the pedigree but the figure. Answers `201` the first time, `200` after, with the same body as `GET`. |
| `DELETE /api/pedigrees/<id>/image/` | Unpublish: the link stops working. Deleting the pedigree or the account does the same. |
| `GET /api/images/<token>.<svg\|png>` | The image, for anyone with the link. Answered with `Cache-Control: public, max-age=300`, so an update shows within five minutes, and `X-Robots-Tag: noindex`, so search engines do not list it. |

A published figure carries the "Hosted on pededit.com" line too. On pededit.com one user may have 50 published images (`published_images_per_user`) of up to 5 MB each (`published_image_max_bytes`); over either the answer is `403` or `413`.

### Errors and limits

- `400`: the input was refused (reasons as above), `data` is missing or cannot be read (cut short, as chat apps do to long links), or a query parameter has an unknown value.
- `413`: the body or `data` is over 1 MB on pededit.com (`render_max_input_bytes`).
- `429`: over the rate limit. Every call above is limited per client address, to 30 a minute on pededit.com (`render`), and an anonymous `from-ped` also counts each family it creates against the anonymous create limits. `Retry-After` gives the seconds to wait.
- `503`: the server cannot draw (a self-hosted copy without Node or without the built renderer, see INSTALL.md). Everything else in the API still works.
- `504`: drawing took longer than 10 seconds (`render_timeout_seconds`).

## Validation on import

The importer never throws. It returns the pedigree together with a list of issues, each with a severity, a code, a message and a dotted path into the document (for example `pedigree.individuals[2].sex`).

Errors block the import:

- the text is not valid JSON, or the root is not an object
- `format` is present but not `"pededit-pedigree"`
- a required field is missing, or a field has the wrong type or an unknown value (including `sibOrder` not being a number): the types, values and required fields of `docs/pedigree-json-schema.json`, which the importer reads; its `pattern`s are not checked
- a partnership's `leftPartner` or `drawnBeside` is not one of its two partners
- duplicate individual, partnership or tag ids
- a partnership refers to an individual that does not exist, or pairs an individual with itself
- a `parentOf` key is not a partnership id, or a listed child does not exist
- an individual is a child of two partnerships, is listed twice under one partnership, or is a child of their own partnership
- circular ancestry (an individual is their own ancestor)

Warnings allow the import and are shown to the user:

- `siblingOrder` was missing and the default was applied
- the document `version` is newer than the editor's
- `pinnedPositions` or `unlockedIndividuals` name an individual that does not exist
- an individual's `tags` or `carrierTags` names a tag that is not in `Pedigree.tags`
- a twin set has a member who is not a child of that partnership, or a member listed in two sets (the set is dropped; a set of fewer than two members is an error)
- `carriedBy` or `socialParents` name nobody in the pedigree, or the person themselves (the reference is dropped)

## Worked example

A three-generation family: grandparents `i1` and `i2`, their affected daughter `i3` (the proband, with one HPO term and a pinned position) and their son `i4`, who died in infancy.

```json
{
  "format": "pededit-pedigree",
  "version": 1,
  "exportedAt": "2026-11-06T09:30:00.000Z",
  "title": "Example family",
  "pedigree": {
    "individuals": [
      { "id": "i1", "sex": "male", "affected": false, "sibOrder": 0, "name": "John" },
      { "id": "i2", "sex": "female", "affected": false, "sibOrder": 0, "name": "Mary", "dob": "1952-03-14" },
      { "id": "i3", "sex": "female", "affected": true, "proband": true, "sibOrder": 0, "hpoTerms": ["HP:0001250"] },
      { "id": "i4", "sex": "male", "affected": false, "deceased": true, "sibOrder": 1, "notes": "Died in infancy" }
    ],
    "partnerships": [
      { "id": "p1", "individual1": "i1", "individual2": "i2" }
    ],
    "parentOf": {
      "p1": ["i3", "i4"]
    },
    "siblingOrder": { "mode": "insertion", "affectedFirst": false },
    "pinnedPositions": { "i3": { "x": 180, "y": 240 } },
    "canvasSettings": { "nodesMoveable": false, "snapToGrid": true, "snapGridSize": 20 },
    "unlockedIndividuals": ["i3"]
  }
}
```

The same family as a bare pedigree is just the value of `"pedigree"` on its own.

## Where the code lives

- API: `backend/api/views.py` (`PedigreeViewSet`), field and structure checks in `backend/api/serializers.py`, rate limits in `backend/api/throttling.py`
- Drawing and PED import through the API: `backend/api/render.py`, which runs `frontend/src/io/render/cli.ts` with Node; the `data` format is `frontend/src/io/share/encode.ts`
- Exporter: `frontend/src/io/json/exporter.ts` (`exportJson`)
- Importer and validator: `frontend/src/io/json/importer.ts` (`importJson`), field rules read from the schema by `frontend/src/io/json/schemaCheck.ts`
- Issue codes and envelope type: `frontend/src/io/json/types.ts`
- Tests: `frontend/src/io/json/__tests__/json.test.ts`
