# NSGC nomenclature in six free pedigree tools

How much of the NSGC pedigree nomenclature (Bennett et al. 2008, PMID 18792771, and the 2022 focused revision, PMID 36106433) each of six free tools can draw, scored on 47 criteria. A second table covers what the tools do beyond the nomenclature.

This comparison was made by the developers of PedEdit, one of the tools in it. If a score is wrong or out of date, please [open an issue](https://github.com/SACGF/pededit/issues) naming the row (such as S08) and we will correct it.

## How it was scored

- **Yes**: the drawing the NSGC recommendations describe can be made with the tool. We gave the other tools the benefit of the doubt: it counts even if it takes typing text by hand, combining options or writing R code, or if a detail such as the symbol's size differs. **Partly**: some of it, or in the tool's own way. **No**: we found no way to do it. Every "partly", and every "yes" given on those generous terms, is explained under [Notes](#notes).
- **Criteria.** We drew them up from the 2008 figures and the 2022 revision. Rows marked (2022) are new or changed in that revision. PedEdit was built to the same reading of the nomenclature, so table 1 favours it, and a count of rows is not a measure of overall quality. Table 2 covers features the other tools offer, including ones PedEdit lacks.
- **Method.** AI agents read each tool's source code and documentation and drew test pedigrees with it. PedEdit's column comes from its own documentation, checked against its exported charts. Scoring was not blinded, and no one outside the project has scored the tools.
- **Not scored:** how well each tool lays out a large or complex family.

| Tool | Version scored, December 2026 |
|---|---|
| [PedEdit](https://pededit.com) | commit 6105d02 |
| [DrawPed](https://www.genecascade.org/DrawPed/) | public release 80e7a29 (2024-01-02), and the live site on 2026-12-14 where we saw it differ |
| [pedigreejs](https://github.com/CCGE-BOADICEA/pedigreejs) | 5.0.2 |
| [QuickPed](https://magnusdv.shinyapps.io/quickped/) | 4.6.1.1, with pedtools 2.12.0 |
| [kinship2](https://cran.r-project.org/package=kinship2) | 1.9.6.2 |
| [Pedixplorer](https://bioconductor.org/packages/Pedixplorer/) | 1.6.0, the R package and its Shiny app |

DrawPed's authors publish [their own comparison](https://www.genecascade.org/DrawPed/comparison.html) of pedigree tools, with different criteria.

## Table 1: NSGC nomenclature

| | PedEdit | DrawPed | pedigreejs | QuickPed | kinship2 | Pedixplorer |
|---|---|---|---|---|---|---|
| **Symbols** | | | | | | |
| S01 Square, circle and diamond (sex not specified) | Yes | Yes | Yes | Yes | Yes | Yes |
| S02 Affected: symbol shaded for one condition | Yes | Yes | Yes | Yes | Yes | Yes |
| S03 Two or more conditions: symbol partitioned, one fill per condition | Yes | Yes | Yes | No | Yes | Yes |
| S04 Fills told apart without colour (patterns: hatches, dots), for black and white print | Yes | No | No | Yes | Yes | Yes |
| S05 Several siblings as one symbol with their number inside | Yes | No | No | Yes | No | No |
| S06 "n" inside the symbol for an unknown number | Yes | No | No | Yes | No | No |
| S07 Deceased: slash through the symbol | Yes | Yes | Yes | Yes | Yes | Yes |
| S08 Proband: arrow with "P" | Yes | Partly | Partly | Yes | No | Yes |
| S09 Consultand: arrow without "P" | Yes | Yes | No | Yes | No | Yes |
| S10 Pregnancy: "P" inside the symbol | Yes | No | No | Yes | No | No |
| S11 Stillbirth: "SB" with the symbol | Yes | Yes | Yes | Yes | Yes | Yes |
| S12 Miscarriage (SAB): small triangle | Yes | Partly | Yes | Yes | Yes | Yes |
| S13 Termination (TOP): triangle with a slash | Yes | No | Yes | Yes | No | Yes |
| S14 Ectopic pregnancy (ECT) | Yes | No | Yes | Yes | Yes | Yes |
| S15 Gestational age or LMP written under a pregnancy or loss | Yes | Yes | Yes | Yes | Yes | Yes |
| S16 Karyotype written under the symbol | Yes | Yes | Yes | Yes | Yes | Yes |
| **Text** | | | | | | |
| T01 Age, or year of birth and death, under the symbol | Yes | Yes | Yes | Yes | Yes | Yes |
| T02 Pedigree number (I-1, II-3): roman numeral generations and numbers | Yes | Yes | Yes | Yes | Yes | Yes |
| T03 Name or identifier under the symbol | Yes | Yes | Yes | Yes | Yes | Yes |
| T04 Free text under the symbol (cause of death, notes, age at onset) | Yes | Yes | Yes | Yes | Yes | Yes |
| **Lines** | | | | | | |
| L01 Relationship line, line of descent, sibship line, individual's lines | Yes | Yes | Yes | Yes | Yes | Yes |
| L02 Siblings in birth order (user controls the order) | Yes | Partly | Yes | Yes | Yes | Yes |
| L03 A person with two or more partners | Yes | Yes | Yes | Yes | Yes | Yes |
| L04 Relationship ended: break (two slashes) in the relationship line | Yes | No | Yes | No | No | No |
| L05 Consanguinity: double relationship line | Yes | Yes | Yes | Yes | Yes | Yes |
| L06 Degree of relationship written above a consanguineous line | Yes | No | No | No | No | No |
| L07 Monozygotic twins: bar between the individual's lines | Yes | No | Yes | Yes | Yes | Yes |
| L08 Dizygotic twins: forked lines, no bar | Yes | No | Yes | Yes | Yes | Yes |
| L09 Twins of unknown zygosity: "?" | Yes | No | No | Yes | Yes | Yes |
| L10 No children by choice (one bar) or infertility (two bars) | Yes | No | No | No | No | Yes |
| L11 Adoption: brackets, dashed line from adoptive parents (in and out) | Yes | No | Yes | No | No | Partly |
| L12 Family history not known: "?" above the symbol | Yes | No | No | Yes | No | No |
| **Assisted reproduction** | | | | | | |
| A01 Donor: "D" inside the symbol | Yes | No | No | Yes | No | No |
| A02 Surrogate: "S" inside the symbol | Yes | No | No | Yes | No | No |
| A03 Donor's line of descent to the child with no relationship line | Yes | No | No | No | No | No |
| **Evaluation** | | | | | | |
| E01 Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022) | Yes | Yes | Yes | Yes | Yes | Yes |
| E02 Documented evaluation: asterisk | Yes | No | No | Yes | No | Yes |
| E03 Carrier, not likely to be affected: dot in the symbol | Yes | No | No | Yes | Partly | Yes |
| E04 Asymptomatic or presymptomatic carrier: vertical line through the symbol | Yes | No | No | No | No | Yes |
| E05 Carrier as a divided symbol, one fill per condition (replaces the dot) (2022) | Yes | No | No | No | Partly | No |
| **Sex and gender** | | | | | | |
| G01 Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it (2022) | Yes | Partly | Partly | Partly | Partly | Partly |
| G02 Diamond for a non-binary or gender diverse person, separate from sex unknown (2022) | Yes | Partly | Partly | Partly | Partly | Partly |
| G03 Variations in sex characteristics noted under the symbol (2022) | Yes | Yes | Yes | Yes | Yes | Yes |
| G04 Pregnancy of known fetal sex: sex symbol with "P" and how it was found (2022) | Yes | No | No | Yes | No | No |
| G05 Same-sex couple drawn as an ordinary couple, with a donor (2022) | Yes | No | No | No | No | Partly |
| **Key** | | | | | | |
| K01 Key (legend) defining every fill and symbol used | Yes | No | No | No | Partly | Partly |
| K02 Pedigree information: reason for referral, recorder, date, informant, ancestry | Yes | No | No | Partly | No | No |
| **Total** | 47 yes, 0 partly | 17 yes, 5 partly | 24 yes, 3 partly | 34 yes, 3 partly | 23 yes, 5 partly | 30 yes, 5 partly |

## Table 2: beyond the nomenclature

| | PedEdit | DrawPed | pedigreejs | QuickPed | kinship2 | Pedixplorer |
|---|---|---|---|---|---|---|
| **Data on the chart** | | | | | | |
| X01 Affection status unknown drawn differently from unaffected | No | Yes | No | Yes | Yes | Yes |
| X02 DNA or sample available marked on the symbol | Partly | No | No | Yes | Yes | Yes |
| X03 Marker genotypes or haplotypes drawn under the symbols | Partly | No | Yes | Yes | Yes | Yes |
| X04 Gene test results as structured fields (gene, result), not free text | Partly | No | Yes | No | No | No |
| X05 Age at diagnosis per condition | Yes | No | Yes | Yes | Yes | Yes |
| **Analysis** | | | | | | |
| X06 Relationship between two people named in words | Yes | No | No | Yes | No | No |
| X07 Relatedness beyond kinship and inbreeding (IBD or identity coefficients) | No | No | No | Yes | No | No |
| X08 Cancer risk model input or output (CanRisk, BOADICEA) | No | No | Yes | No | No | No |
| X09 Trim a pedigree to the people informative for analysis | Partly | No | No | Yes | Yes | Yes |
| **Working with it** | | | | | | |
| X10 Several families in one file, chosen on import | Yes | Yes | No | Yes | Yes | Yes |
| X11 Library of ready-made pedigrees or relationships to start from | Yes | Yes | Yes | Yes | Yes | Yes |
| X12 Several people edit the same pedigree (shared editing link) | Yes | Yes | No | No | No | No |
| X13 Chart drawn from a script or URL, with no browser | Yes | Yes | No | Yes | Yes | Yes |
| X14 The editor embedded in another web application as a library | Partly | No | Yes | No | No | Yes |
| **Also in DrawPed's comparison** | | | | | | |
| X15 Refuses or warns about impossible families (sex of a parent, dates, invalid PED) | Yes | Yes | Yes | Yes | Yes | Yes |
| X16 Consanguinity found from the family structure, with no user input | Yes | Yes | Yes | Yes | Yes | Yes |
| X17 Children sorted by age automatically | Yes | No | No | No | No | No |
| X18 Several unconnected families in one chart | Yes | No | Yes | Yes | Yes | Yes |
| **Large pedigrees** | | | | | | |
| X19 A wide pedigree wrapped into a U (view and export), so it fits a page | Partly | No | No | No | No | No |
| **Total** | 10 yes, 6 partly | 7 yes, 0 partly | 9 yes, 0 partly | 13 yes, 0 partly | 11 yes, 0 partly | 12 yes, 0 partly |

## Notes

### PedEdit

- **X02** DNA or sample available marked on the symbol: No field of its own; a dot tag ("DNA sample stored") marks the symbol and is named in the key
- **X03** Marker genotypes or haplotypes drawn under the symbols: No genotype fields; a text tag ("e4", "+/-") is written under the symbol and keyed, one value per tag
- **X04** Gene test results as structured fields (gene, result), not free text: Evaluations are free text with a result (+, -, u), not gene and result fields
- **X09** Trim a pedigree to the people informative for analysis: Hide descendants, and export only the selected people; nothing chooses the informative people
- **X14** The editor embedded in another web application as a library: An image link puts a drawn pedigree in a page; the editor as a package is planned ([#52](https://github.com/SACGF/pededit/issues/52))
- **X19** A wide pedigree wrapped into a U (view and export), so it fits a page: U-shape on the toolbar (view, editable) and in export. Queen Victoria (6 generations, all 49 people drawn) goes from a 1473 x 572 px strip to a 1207 x 1234 px portrait figure, the couple at the base and each branch up the sides. Names on the arms are crossed by lines ([#293](https://github.com/SACGF/pededit/issues/293)); families with two founder lineages or more than two partners lose people ([#213](https://github.com/SACGF/pededit/issues/213), e.g. 63 of 100 in the large family example)

### DrawPed

- **S08** Proband: arrow with "P": Click menu "Proband" (#PROBAND flag) draws an arrow at lower left, but with no "P"; docs say it is really the consultand mark and proband and consultand are not told apart
- **S11** Stillbirth: "SB" with the symbol: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores), with the deceased slash
- **S12** Miscarriage (SAB): small triangle: Click menu "Miscarriage" (#MISCARRIAGE): the sex symbol drawn at half size and crossed out, not a triangle (a stated deviation from NSGC); a miscarriage may not have children
- **S15** Gestational age or LMP written under a pregnancy or loss: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **S16** Karyotype written under the symbol: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **T01** Age, or year of birth and death, under the symbol: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **T02** Pedigree number (I-1, II-3): roman numeral generations and numbers: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **T04** Free text under the symbol (cause of death, notes, age at onset): Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **L02** Siblings in birth order (user controls the order): No way to set the order: it comes from DrawPed's traversal and layout search. Its FAQ says children are ordered by ID; a test render kept file order (C1, Z3, Z1), not ID order. No birth dates or ages
- **L03** A person with two or more partners: Counted as yes: up to two partners, one on each side; three or more is refused with an error
- **E01** Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022): Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)
- **G01** Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it: the symbol for the gender can be chosen and AMAB, AFAB or UAAB put in the name, but the tool then treats it as the person's sex
- **G02** Diamond for a non-binary or gender diverse person, separate from sex unknown: One diamond for sex 0, labelled "Unknown/other sex" in the menu; non-binary and sex unknown are not told apart
- **G03** Variations in sex characteristics noted under the symbol: Counted as yes: the name under the symbol can hold it (one word, unique in the family, with dashes and underscores)

### pedigreejs

- **S08** Proband: arrow with "P": proband checkbox draws an arrow at lower left, but with no "P"
- **S12** Miscarriage (SAB): small triangle: Counted as yes: Miscarriage checkbox draws a triangle, but full symbol size, not small
- **S13** Termination (TOP): triangle with a slash: Counted as yes: Termination checkbox draws the same triangle as miscarriage; the slash appears only if the person is also set Deceased
- **S14** Ectopic pregnancy (ECT): Counted as yes: the miscarriage triangle with ECT as a label (a dataset key listed in opts.labels by the host page)
- **S15** Gestational age or LMP written under a pregnancy or loss: Counted as yes: any text can be put under the symbol, so this can be written by hand (a dataset key listed in opts.labels by the host page)
- **S16** Karyotype written under the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (a dataset key listed in opts.labels by the host page)
- **T02** Pedigree number (I-1, II-3): roman numeral generations and numbers: Counted as yes: any text can be put under the symbol, so this can be written by hand (a dataset key listed in opts.labels by the host page)
- **T04** Free text under the symbol (cause of death, notes, age at onset): Counted as yes: no notes field in the UI; a host page can list any dataset key in opts.labels to print it under the symbol; age at diagnosis per condition is printed ("breast: 45")
- **E01** Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022): Counted as yes: gene tests (BRCA1, BRCA2, PALB2 and other cancer genes) printed as "BRCA1+" / "-" under the symbol, and breast pathology (ER, PR...); fixed cancer-gene list, no general evaluation text
- **G01** Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it: the symbol for the gender can be chosen and AMAB, AFAB or UAAB written under it by hand, but the tool then treats it as the person's sex
- **G02** Diamond for a non-binary or gender diverse person, separate from sex unknown: a diamond can be drawn, but it is the symbol for sex unknown and the two are not told apart
- **G03** Variations in sex characteristics noted under the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (a dataset key listed in opts.labels by the host page)
- **X08** Cancer risk model input or output (CanRisk, BOADICEA): Counted as yes: Model input only: reads and writes CanRisk files (BOADICEA/CanRisk pedigree format v1 to v4) with cancers, ages, gene tests and pathology; the risk calculation itself is done by CanRisk, not pedigreejs
- **X11** Library of ready-made pedigrees or relationships to start from: Counted as yes: Reset starts from a proband with parents; the library also builds a first-degree or second-degree starter family when the host page offers a "default_fam" choice (not present in the stock demo). Nine documentation example pages each open an editable pedigree

### QuickPed

- **S04** Fills told apart without colour (patterns: hatches, dots), for black and white print: Counted as yes: Only three non-colour looks: hatched, solid black, solid gray (plus dashed outline); no dot or other patterns
- **S05** Several siblings as one symbol with their number inside: Counted as yes: No count symbol; a number can be typed inside a single symbol as text (inside annotation)
- **S06** "n" inside the symbol for an unknown number: Counted as yes: As S05: 'n' typed inside a symbol as text
- **S08** Proband: arrow with "P": Counted as yes: Proband button draws an arrow at lower left but with no 'P'; 'P' can be added as bottomleft text
- **S09** Consultand: arrow without "P": Counted as yes: The same arrow (no P) is the only arrow; no separate consultand, so proband and consultand cannot be told apart unless 'P' is typed by hand
- **S10** Pregnancy: "P" inside the symbol: Counted as yes: 'P' typed inside the symbol as text; no pregnancy status
- **S11** Stillbirth: "SB" with the symbol: Counted as yes: No stillbirth status; deceased slash plus 'SB' typed as text
- **S13** Termination (TOP): triangle with a slash: Counted as yes: Miscarriage + Deceased gives a slashed triangle; no termination status, 'TOP' only as text
- **S14** Ectopic pregnancy (ECT): Counted as yes: Triangle with 'ECT' typed as text
- **S15** Gestational age or LMP written under a pregnancy or loss: Counted as yes: Free text only (e.g. bottom position)
- **S16** Karyotype written under the symbol: Counted as yes: Free text only
- **T01** Age, or year of birth and death, under the symbol: Counted as yes: No age or date fields; typed as free text around the symbol (bottom slot can overlap the ID label, right/bottomright are clear)
- **L02** Siblings in birth order (user controls the order): Counted as yes: Add sibling to the left or right sets order when created; no reordering afterwards
- **L12** Family history not known: "?" above the symbol: Counted as yes: '?' typed in the top text position
- **A01** Donor: "D" inside the symbol: Counted as yes: 'D' typed inside the symbol as text; no donor role
- **A02** Surrogate: "S" inside the symbol: Counted as yes: 'S' typed inside the symbol as text; no surrogate role
- **E01** Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022): Counted as yes: Free text (e.g. 'E+' or a result) near the symbol; R plot(textAbove=) can also write it above
- **E02** Documented evaluation: asterisk: Counted as yes: R only: plot(starred=) appends '*' to the label; in the app '*' only as typed text
- **G01** Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it: the symbol for the gender can be chosen and AMAB, AFAB or UAAB written under it by hand, but the tool then treats it as the person's sex
- **G02** Diamond for a non-binary or gender diverse person, separate from sex unknown: a diamond can be drawn, but it is the symbol for sex unknown and the two are not told apart
- **G03** Variations in sex characteristics noted under the symbol: Counted as yes: Free text only
- **G04** Pregnancy of known fetal sex: sex symbol with "P" and how it was found: Counted as yes: Sexed symbol with 'P' typed inside as text; no pregnancy status
- **K02** Pedigree information: reason for referral, recorder, date, informant, ancestry: R only: plot(title=) adds a title; the app has no title or pedigree information fields
- **X01** Affection status unknown drawn differently from unaffected: Counted as yes: No unknown affection status (a loaded PED's 5th column only marks 2 as affected); '?' typed inside the symbol as text
- **X02** DNA or sample available marked on the symbol: Counted as yes: R only: plot(starred=) appends '*' to the label; in the app only as typed text
- **X03** Marker genotypes or haplotypes drawn under the symbols: Counted as yes: R only: markers attached to the ped and plot(marker=) writes genotypes under each symbol; not in the app
- **X05** Age at diagnosis per condition: Counted as yes: No condition or age fields; an age typed as text near the symbol, not linked to a condition
- **X09** Trim a pedigree to the people informative for analysis: Counted as yes: R only: pedtools trim() removes uninformative leaves (e.g. untypedMembers); not in the app
- **X10** Several families in one file, chosen on import: Counted as yes: The app refuses a file with several families ('Only 1 pedigree is allowed'); R only: readPed() returns one ped per family
- **X13** Chart drawn from a script or URL, with no browser: Counted as yes: R only: pedtools plot() draws from a script, and the app's 'R code' button exports that script; no URL
- **X18** Several unconnected families in one chart: Counted as yes: The app refuses unconnected families ('Only connected pedigrees are allowed'); R only: plot() of a pedList draws them side by side

### kinship2

- **S11** Stillbirth: "SB" with the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (id label)
- **S12** Miscarriage (SAB): small triangle: Counted as yes: sex "terminated" draws a triangle (full symbol size, not small); one code for any pregnancy loss, no SAB/TOP/ECT distinction
- **S14** Ectopic pregnancy (ECT): Counted as yes: the pregnancy loss triangle with ECT typed in the id label
- **S15** Gestational age or LMP written under a pregnancy or loss: Counted as yes: only as free text typed into the id label vector
- **S16** Karyotype written under the symbol: Counted as yes: only as free text typed into the id label vector
- **T01** Age, or year of birth and death, under the symbol: Counted as yes: no age or date fields; user pastes them into the id argument (newlines allowed), drawn under the symbol
- **T02** Pedigree number (I-1, II-3): roman numeral generations and numbers: Counted as yes: any text can be put under the symbol, so this can be written by hand (id label)
- **T04** Free text under the symbol (cause of death, notes, age at onset): Counted as yes: free text only by composing the id label vector by hand
- **L02** Siblings in birth order (user controls the order): Counted as yes: sibling order follows data order or hints$order; vignette reorders subjects to change layout; not strictly birth order
- **E01** Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022): Counted as yes: only as free text in the id label
- **E03** Carrier, not likely to be affected: dot in the symbol: no dot; a carrier column can be passed as an extra affected column and shows as a shaded section
- **E05** Carrier as a divided symbol, one fill per condition (replaces the dot): a carrier status can be one more affected column, giving a divided symbol, but carrier and affected for the same condition are not distinguished
- **G01** Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it: the symbol for the gender can be chosen and AMAB, AFAB or UAAB written under it by hand, but the tool then treats it as the person's sex
- **G02** Diamond for a non-binary or gender diverse person, separate from sex unknown: a diamond can be drawn, but it is the symbol for sex unknown and the two are not told apart
- **G03** Variations in sex characteristics noted under the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (id label)
- **K01** Key (legend) defining every fill and symbol used: pedigree.legend() draws a key to the affected columns only (pie with labels); not to symbols, slash or other marks
- **X02** DNA or sample available marked on the symbol: Counted as yes: no availability mark on the normal plot (only via col= per person); plot of a pedigree.shrink colours available people
- **X03** Marker genotypes or haplotypes drawn under the symbols: Counted as yes: no genotype display; only as free text in the id label
- **X05** Age at diagnosis per condition: Counted as yes: no age or condition fields; only as free text in the id label
- **X11** Library of ready-made pedigrees or relationships to start from: Counted as yes: no library; example datasets sample.ped and minnbreast ship with the package

### Pedixplorer

- **S04** Fills told apart without colour (patterns: hatches, dots), for black and white print: Counted as yes: fill table has density and angle columns for hatching, set by hand in R (R only); default and app use colours
- **S11** Stillbirth: "SB" with the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (label argument)
- **S14** Ectopic pregnancy (ECT): Counted as yes: "ECT" draws a triangle with "ECT" under it, but also adds the TOP slash
- **S15** Gestational age or LMP written under a pregnancy or loss: Counted as yes: only via the label argument (any column as text under the symbol), R only
- **S16** Karyotype written under the symbol: Counted as yes: only via the label argument, R only
- **T02** Pedigree number (I-1, II-3): roman numeral generations and numbers: Counted as yes: any text can be put under the symbol, so this can be written by hand (label argument)
- **T04** Free text under the symbol (cause of death, notes, age at onset): Counted as yes: label argument puts any column under the symbol, R only; in the app, extra columns appear only as hover tips in interactive mode
- **L02** Siblings in birth order (user controls the order): Counted as yes: sibling order from data order or horder hints, R only
- **L11** Adoption: brackets, dashed line from adoptive parents (in and out): adopted draws brackets only, no dashed line from adoptive parents and no in/out distinction. Bug in 1.6.0: brackets are gated on the asymptomatic index (line 373 tests idx_asym), so they vanish when nobody is asymptomatic, and plot() errors when someone is asymptomatic but nobody adopted; kinship() refuses adopted people
- **E01** Evaluation or test result under the symbol ("E+" in 2008, plain result in 2022): Counted as yes: only via label text, R only
- **G01** Symbol drawn by gender identity, sex assigned at birth (AMAB, AFAB, UAAB) under it: the symbol for the gender can be chosen and AMAB, AFAB or UAAB written under it by hand, but the tool then treats it as the person's sex
- **G02** Diamond for a non-binary or gender diverse person, separate from sex unknown: a diamond can be drawn, but it is the symbol for sex unknown and the two are not told apart
- **G03** Variations in sex characteristics noted under the symbol: Counted as yes: any text can be put under the symbol, so this can be written by hand (label argument)
- **G05** Same-sex couple drawn as an ordinary couple, with a donor: judged from the code, not a drawing: validity flags a mother who is not female (error column); same-sex couple with donor not representable
- **K01** Key (legend) defining every fill and symbol used: legend=TRUE (and the app's legend panel) keys sex shapes, availability border and affection fills; not slash, arrows, dot, asterisk, triangles
- **X03** Marker genotypes or haplotypes drawn under the symbols: Counted as yes: no genotype display; only via label text, R only
- **X05** Age at diagnosis per condition: Counted as yes: no age at diagnosis field; only via label text, R only
- **X11** Library of ready-made pedigrees or relationships to start from: Counted as yes: no library; app 'Use test data' loads the sampleped dataset; package ships sampleped, minnbreast, relped
- **X14** The editor embedded in another web application as a library: Counted as yes: ped_ui() and ped_server() are exported, so the whole app can be put in another Shiny (R) application; no JavaScript library
- **X18** Several unconnected families in one chart: Counted as yes: package plots unconnected families side by side; the app splits them into subfamilies and shows one at a time
