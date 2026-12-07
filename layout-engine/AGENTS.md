# layout-engine/ — agent notes

TypeScript port of the kinship2 R pedigree layout algorithm, the npm
workspace package `@pedigree-editor/layout-engine`, set up to be published to
npm (#22, see "Publishing" below). It has no React or DOM dependency and is
consumed by the frontend.

Read `claude/layout_engine_guide.md` before touching anything here or in the
renderer. It explains `LayoutResult` (n, nid, pos, fam, spouse), the 1-based
indexing convention inherited from R, and the three rendering rules.

## Files

- `types.ts` — the canonical `Pedigree` data model (Individual, Partnership,
  parentOf, Tag, CanvasSettings, pinnedPositions). The Django `JSONField`
  serializer and the Zustand store mirror this exactly. Change it here first,
  then `backend/api/serializers.py`, then the store. `Individual.hpoTerms`
  has no editor UI yet (#46): JSON and CSV carry it, PED drops it.
- `kindepth.ts` — generation assignment. `alignPedigree` first calls it with
  `align=true` (tries to level spouses) and falls back to `align=false` when
  that fails.
- `autohint.ts` — spouse and ordering hints. Full port of the kinship2
  duplicate fixup (sibling shift plus spouse hints) and of its twin handling
  (#11): `Partnership.twins` plays the part of R's `relation` matrix, a twin
  set gets the mean of its members' ranks plus a per-member offset, and
  `shift` moves a whole set (twice over for monozygotic). PED input has no
  twins, so the oracle comparisons are unaffected. No connected-component
  pass is needed (#39): alignped1 builds one founder's tree at a time and
  alignped3 sets the trees side by side, so unrelated families never
  interleave, and the editor lays each family out alone anyway
  (`families.ts`). `tests/components.test.ts` pins this.
- `alignped1.ts` to `alignped4.ts`, `alignPedigree.ts` — the kinship2 placement
  pipeline. alignped4 runs a quadratic program with `rowqp.ts`, falling back
  on `quadprog.ts`.
- `families.ts`: `alignPedigreeByFamily`, used in place of `alignPedigree`
  (#64). Its one caller is `frontend/src/pedigree/layoutCache.ts`, through
  which the canvas, the exports and de-identification lay out. R's `align.pedigree`
  packs disconnected families into shared rows at ordinary spacing, so they
  read as one family; this lays out each family alone and joins them with
  `FAMILY_GAP`, with unconnected people last. With one family it returns
  `alignPedigree` unchanged, so keep `alignPedigree` R-faithful for the oracle.
- Assisted reproduction (#45) needs nothing in kinship: a donor is in the
  child's partnership as its genetic parent. `carriedBy` and
  `socialParents` (lines on the drawing only) touch the layout in two
  places: `splitFamilies` joins those people to the child's family, and
  `alignPedigree`'s `appendIsolated` puts such a person with no partner or
  parents of their own in the row above the child (`assistedLevels`)
  instead of the founder row. Two more, for NSGC Fig. 3 ("the pregnancy
  ... below the woman who is carrying the pregnancy"), in `assisted.ts`:
  `placementParentOf` moves a child carried by the partner of its genetic
  father under that couple for the layout only (`alignPedigree` swaps it
  into `parentOf` before `pedigreeToLayoutInput`, so the donor pair becomes
  a childless couple and the donor stays beside the father), and
  `shiftUnderCarrier` moves an only child with no partner under
  `carrierAbove` after `appendIsolated`, as far as its row neighbours
  allow. PED input never has them.
- Same-sex couples (#105): `pedigreeToLayoutInput` gives every couple a
  father role and a mother role, a male taking the father role. Two women
  who each have a child by a man (or a donor) would then hold the mother
  role in one couple and the father role in their own, and alignped1 sees
  only half of such a person's marriages (a donor pair drawn apart, a
  child with no line). `resolveRoleConflicts` recolours the roles of that
  partnership component (two-colouring, keeping the most people in the role
  of their sex) only when such a conflict exists, so opposite-sex pedigrees
  and the oracle are unchanged. Roles, not sex, are what alignped1 reads.
- `partnerSides.ts` — which side a partner is drawn on (#106).
  `Partnership.leftPartner` reaches kinship2 as its own input, a spouse hint
  row `[left, right, anchor]` (`applyPartnerSides`, run in `alignPedigree`
  on whatever hints it has, including autohint's trial runs, so the
  duplicate fixup works around the choice). A row autohint already wrote
  for the couple keeps its anchor, flipped with the row. A hint alone
  cannot swap two partners who both have parents drawn (each is drawn by
  their own sibship, so the moved one would be drawn twice), so
  `preferPartnerLineages` (called from `autohint`) also gives the left
  partner's ancestors the earlier ranks among the slots the two lines hold
  at each generation; the same for two partners drawn either side of one
  person. Nothing changes when no partnership has `leftPartner`, so the R
  oracle is unaffected. `drawnLeftPartner` reads the side back from a
  layout. Ranks do not decide which side of one person their partners go
  (alignped1 takes them in spouse list order), so where two lines part at
  someone with two partners (half brothers) the ranks alone cannot swap the
  families: `lineageSides` gives those couples above the sides the choice
  needs. It and `mirroredRunSides` (every couple of a run of partners
  reversed) only propose sides; the editor's swap tries them after the
  couple alone and stores them only when every side is drawn as chosen.
  Where kinship2 still cannot draw a chosen side without a duplicate, the
  editor refuses the swap (`frontend/src/pedigree/partners.ts`).
- `Partnership.drawnBeside` (#205) is the anchor of that same hint row:
  which partner's place the couple is drawn at, so who is drawn twice in a
  family with a loop. alignped1 draws a couple anchored on someone only when
  it places that person in their own right, so three things keep a choice
  from losing a couple:
  - `anchorablePartners` (`alignPedigree.ts`) ignores an anchor on someone
    who is only ever drawn as a partner (married in, or a founder the
    traversal does not start from) or who is in the higher of two
    generations. Without it, about a third of all couple and partner
    choices over the examples drew no couple line or threw.
    `drawnBesideChoices` gives the partners that pass, for the editor's menu.
  - A row needs a side to carry an anchor (`sl3` is 1 or 2), so with no
    `leftPartner` the couple takes the side of autohint's row for it, else
    `individual1` on the left. The editor always stores a side with it.
  - Several anchors on one run of partners can still give a marker that
    `resolveCouple` reads as another couple's (`D A C B` with A and B a
    couple hopping over C, and D a partner of C). `alignPedigree` checks the
    slots before the quadratic program (`drawsEveryCouple`) and, when a
    couple or a child's line is lost, lays the family out again with every
    `drawnBeside` dropped, calling `AlignOptions.onChoicesIgnored`.
    `drawnBesideConflict` (`families.ts`) asks that without the quadratic
    program; the editor refuses a choice that would cause it.
  Nothing changes when no partnership has `drawnBeside`, so the R oracle is
  unaffected. Tests: `tests/drawnBeside.test.ts`.
- `kinship.ts` — `kinshipCoefficients` (#32): kinship of any two people and
  the inbreeding coefficient, by the same parents-first recursion as
  kinship2's `kinship()`. Not part of the layout. It follows blood rather
  than the drawing: someone `adopted: "in"` is a founder, and a monozygotic
  twin set is one row of the matrix (dizygotic and unknown zygosity are
  ordinary siblings). `{ chromosome: "X" }` gives X-linked kinship (#87),
  which finds the mother by sex, not by side of the couple. Unknown sex is
  worked out both ways and a value is NaN only where the answers differ;
  kinship2 instead gives NA for an unknown-sex child's whole row and 0 on an
  unknown-sex founder's diagonal, and returns `sex / 2` for a one-person
  pedigree (male 1/2, wrong), so the oracle leaves those families out of
  `pairs_x`. Ground truth is
  `tests/oracle/kinship.json`, written by `scripts/kinship-oracle.R` (every
  related pair of 27 PED files, autosomal `pairs` and X-linked `pairs_x`,
  plus twin cases built in the script because PED cannot name twins); the PED comparison runs in the frontend
  (`src/io/__tests__/kinshipOracle.test.ts`) since the importer lives there.
  R refuses families the editor accepts (a father recorded as female), and
  the script skips those.
- `pedigreeToGeometry.ts` — turns a Pedigree into pixel coordinates using the
  same constants as the frontend (slot 80, row 120, node 40). It is the
  package's pixel geometry for users who draw without the editor (README).
  The editor does not draw with it: the canvas and the exports draw the
  frontend's scene (`frontend/src/pedigree/scene.ts`, #146), which adds
  pins, snapping, labels, duplicate arcs and assisted lines.
  A hopping couple line's route (#206) comes from `hopLine.ts`, which the
  frontend's `couplePath.ts` calls with its own constants, so the package
  and the editor draw it the same way;
  `frontend/src/pedigree/__tests__/engineGeometry.test.ts` checks the two
  agree. `descentX` (same file) is shared the same way: an only child the
  layout leaves a few pixels off the middle of its parents is reached by one
  straight line, not a bar a few pixels long. Keep `DEFAULT_CONSTANTS` equal to `frontend/src/pedigree/constants.ts`.
- `utils.ts` — `buildLayoutInput` (graph to 1-based flat arrays) and
  `buildPedigreeFromFlat`.
- `rowqp.ts` — the quadratic program solver (#260): a primal active set
  method. The constraints held as equalities join each row's slots into
  blocks that move together, so each step is an unconstrained problem with
  one unknown per free block, factorised sparse (LDL^T, fewest neighbours
  first; pedigrees are close to trees, so there is little fill). It starts
  from every row packed to the left and drops every constraint with a
  negative multiplier at once until a round makes no progress, then one at
  a time. It finds the same minimum as quadprog but rounds differently:
  D's 1e-8 regularisation leaves some directions nearly flat, so positions
  differ in about the fifth decimal place (at most 1.7e-5 slots over the
  test data), and quadprog's own answer can break a spacing constraint by
  as much (4e-7 on `couples.json`, 2e-4 on random problems). Where they
  differ this one's objective is the lower, and it keeps the constraints
  exactly: a block's slots are whole numbers apart. A position that lands
  exactly halfway between two snap grid points can round the other way
  from before. `tests/rowqp.test.ts` checks it against quadprog on random
  problems of a layout's shape.
- `quadprog.ts` — R quadprog's Goldfarb-Idnani method, ported from the
  `quadprog` npm package (MIT, kept in its header) with every operation in
  the same order, so it returns the package's numbers exactly. alignped4
  uses it only if `rowqp.ts` gives up (it has not on any test or random
  problem), which gives kinship2's numbers bit for bit; forcing that path
  reproduces every layout from before #260. Matrices are flat column-major
  `Float64Array`s, 1-based, and each product with a constraint column runs
  over its non-zero rows only (`anzRow`).

## Width slack (#82)

kinship2 caps the drawing at `max(width, widest row)` with `width` 10, so a
pedigree narrower than 10 slots has room to centre sibships under their
parents and a wider one has none: its widest row is packed solid and every
other row must fit inside it. That is where sibships hanging to one side of
their parents come from (and the overlapping sibship bars of #80).

`AlignOptions.widthSlack` (default 0, as in R) adds slots to that cap in
alignped4. `alignPedigreeByFamily` sets it to `RELAXED_WIDTH_SLACK` (2) when
the pedigree's `canvasSettings.layoutWidth` is "relaxed", so the canvas, the
exports and the lint all follow the pedigree's own setting; plain
`alignPedigree` never reads the setting. Only positions move, never slots.
The optimiser limits itself: with no cap at all it took at most about three
extra slots on the examples and corpus, and two gets nearly all of the gain.
The default stays "minimal" because pinned positions are absolute: widening
an existing pedigree moves the auto-placed nodes relative to its pins.

## Faithful core, improvements on top (decided November 2026, #76)

kinship2's layout code is effectively frozen upstream, so fidelity buys a
regression oracle, not improvements. The policy is to diverge where kinship2 is
demonstrably worse, while keeping the port as the tested baseline:

- Slot structure (n, nid, fam, spouse) from `alignPedigree` with default
  options matches R exactly, and the oracle test
  (`frontend/src/io/__tests__/kinship2Oracle.test.ts`) enforces it with an
  empty `STRUCTURE_DIVERGENCES`. Keep it that way: anything that changes who
  sits where, such as the spouse hint and sibship reordering work in #76, goes
  behind an option or into the `families.ts` path, not into the default run.
- Positions already depart from R inside `alignPedigree`: post-QP centering
  and appended isolated individuals. The oracle test lists every fixture that
  differs in `POSITION_DIVERGENCES` with a reason, and fails if a listed
  divergence disappears, so the list stays honest. New position passes follow
  the same rule.
- Each improvement ships with its own fixtures (SVG snapshots, #69; the
  historic examples from #33 are the corpus). A layout cost function
  (crossings, duplicate copies, dashed arc length, pass-through hops) is the
  intended regression guard for passes beyond the core: no worse than kinship2
  on every fixture, better on the ones targeted.
- How that is wired: `AlignOptions.improve` (default false) switches the
  passes on; `alignPedigreeByFamily` sets it unless told otherwise, so the
  canvas, exporters and lint get them while a plain `alignPedigree` call,
  and `__pededit.align()`, stay R-faithful. The first pass is
  `balanceSpouseHints` in `autohint.ts` (#76): when someone drawn once has
  two hinted partners on the same side, the later hint flips to the other
  side, keeping its anchor on that person. `frontend/src/pedigree/layoutCost.ts`
  is the cost function so far (duplicates, hops, arc length, width) and
  `frontend/src/pedigree/__tests__/balancePartners.test.ts` is the guard: no
  worse on every example and oracle fixture, every other fixture's node
  positions identical unless a duplicate or a hop went, Targaryen's hop gone.
  `buildScene(p, { improveLayout: false })` gives the plain port for such
  comparisons.
- The second pass is `swapFamilies` in `autohint.ts` (#77). The fixup moves a
  duplicate to the edge of its own sibship and never reorders the generation
  above, yet the side each partner of a couple is on, when both have parents,
  follows from the order of their families, and so does everything below
  them. When duplicates remain, each such couple is tried the other way round
  (`orderLineages` in `partnerSides.ts`, the same rank swap a chosen
  `leftPartner` makes), the fixup is rerun, and the best swap of the round is
  kept, up to three rounds and 40 trials. Things to know:
  - It only runs when the fixup left a duplicate, so most pedigrees pay
    nothing. A trial is a whole fixup without the quadratic program: about
    2 ms on Targaryen (96 people, 14 such couples), 70 ms for the pass in
    Node. How it is kept to that is under "Speed" below.
  - A swap is kept for fewer duplicates, or the same number with shorter
    arcs. The arc-only step is needed: `targaryen.ped` takes one such swap
    before the swap that draws Laenor once.
  - Trial layouts are packed to the left (`align: false`), so columns of
    different rows do not line up. `duplicateCost` therefore counts copies on
    different rows as one slot apart. Measuring them by column moved
    Amaranta Úrsula to the middle of her sibship in the Buendías, with her
    arc drawn across her sister's marriage.
  - Couples with `leftPartner` are never tried, and the chosen sides are
    applied again after each trial swap, so they win.
  - It picks whatever swap scores best, not the one a reader might expect:
    on Targaryen it moves Corlys and Rhaenys to the right of Viserys, not
    Aemma to his left, so Alicent still comes before Aemma.

## Speed (#42, #189)

- `alignped4`'s quadratic program was over 90% of a layout at 238 and 513
  people with quadprog's dense method (about 50 ms and 0.45 s in Node,
  growing eightfold for twice the people). With `rowqp.ts` a whole layout
  of 238 or 513 people takes about 10 or 30 ms in Node.
  Everything before it (`kindepth`, `autohint`, `alignped1` to `alignped3`)
  is the rest. With `improve` on and duplicates left after the fixup,
  `swapFamilies` adds up to 40 more fixups (see above), which is most of
  Targaryen's time.
- The duplicate fixup and the family swaps lay one family out about a
  hundred times on Targaryen, so each of those layouts is kept cheap, with
  the same result:
  - `prepareLayout` (`alignPedigree.ts`) does once what does not depend on
    the hints (the placement parents, `LayoutInput`, the generations, and
    each person's ancestors as they are asked for), and every run of the
    fixup lays out from it with `alignPrepared`.
  - The fixup returns the layout it made last, which is the layout of the
    hints it returns unless `balanceSpouseHints` changed them, so a trial is
    scored without laying it out again; and `swapFamilies` fixes each
    distinct order once, since different swaps can give the same ranks.
  - alignped1 and alignped3 make a fresh state for every person and every
    merge. Each of its arrays is one block of all its rows (`FlatState` in
    `rows.ts`, row i at `i * stride`), cut from a large shared arena, as
    are the `n` arrays and the shrinking spouse list: a view per row, or a
    typed array of its own (which gets a buffer outside the heap), cost
    more than the work done with it. `rowsOf` gives the finished tree as
    rows once, for `alignped4` and the rest of `alignPrepared`.
- `LAYOUT_VERSION` (`layoutVersion.ts`) names the engine's output. The editor
  saves the layout of a large pedigree with it (#257) and ignores a saved
  layout of another version, so raise it with any change that moves anyone.
  A change that gives every layout bit for bit as before (the speed work
  above, checked by laying out every example and test data file before and
  after) leaves it.
- The engine keeps nothing between calls. The editor keeps results itself
  (`frontend/src/pedigree/layoutCache.ts`), through `AlignOptions.alignFamily`,
  which `alignPedigreeByFamily` calls in place of `alignPedigree` for each
  family.
- `alignped4` builds `D = P'P` sparse, from the penalty rows' non-zero
  entries, summed in the same order as the full product, so the quadprog
  fallback still gives its old numbers bit for bit.

## Conventions

- Internal arrays are 1-based with index 0 unused, matching the R source.
  Public `LayoutResult` levels are 0-based. Do not "fix" this; the frontend
  depends on it.
- Spouse copies appear as `index + 0.5` in `nid`. A person can appear in two
  slots when they have children with two partners.
- Keep the algorithm deterministic. Tests compare exact positions.
- Childless partnerships are a departure from R: kinship2 only learns about a
  couple from a child's findex/mindex, so `pedigreeToLayoutInput` puts them in
  `LayoutInput.childlessCouples`, and kindepth's spouse alignment, the
  spouselist and `buildPartnerSet` read them from there. PED input never has
  any, so the oracle comparisons are unaffected.
- kinship2 bug: when `autohint()` fails ("autohint bug 3"), `align.pedigree`
  falls back to `order = seq_len(max(1, dim(ped)))`, and `dim()` of a pedigree
  is NULL, so every rank but the first is NA. Our `autohint` falls back to the
  plain order R meant, and `scripts/kinship2-oracle.R` passes that order too
  (flagging `autohint_failed`), so the oracle compares like with like. Calling
  R's `align.pedigree` directly on such a pedigree gives a different, NA-driven
  layout. Example: `tests/partner_chain.test.ts`.
- R for the oracle without sudo: micromamba from micro.mamba.pm, then
  `micromamba create -p <dir> -c conda-forge r-base r-kinship2 r-jsonlite`.

## Publishing (#22)

- **`package.json` describes the published package**, so `main`, `types` and
  `exports` point at `dist/`, which is not committed and which nothing in
  this repository reads. The frontend imports `src/index.ts` through an
  alias, in three places that must stay in step: `frontend/vite.config.ts`,
  `frontend/vitest.config.ts` and `paths` in `frontend/tsconfig.app.json`.
  So the dev server, the tests, the type check and the production build need
  no build of the engine, and a checkout whose `node_modules` link points at
  another checkout's engine still gets its own. Anything new that resolves
  the package by name outside Vite and `tsc` (a Node script, another
  workspace) needs the same alias, or it will look for `dist/`.
- **Build**: `npm -w layout-engine run build` (`scripts/build.mjs`) runs
  `tsc -p tsconfig.build.json` into `dist/` (ES modules and `.d.ts`, one file
  per source file). `prepack` runs it, so
  `npm pack` and `npm publish` cannot ship a stale build. ESM only:
  `require()` of it works from Node 20.19, and a second CommonJS build was
  not worth the dual-package trouble. CI runs
  `npm -w layout-engine pack --dry-run` so the build is exercised on every
  push, since nothing else uses it.
- **The tarball** is `dist/`, `README.md`, `CHANGELOG.md`, `LICENSE` and
  `package.json` (the `files` field). No source, tests or oracle data.
- **Public API**: `src/index.ts` is grouped into layout, kinship, the data
  model, and a last group exported only because the editor and its tests
  call it (`kindepth`, `autohint`, `buildLayoutInput`, the partner side and
  assisted reproduction hooks). The README lists the first three as the API
  and the last as free to change. Put a new export in the right group and,
  when it is public, in the README and `CHANGELOG.md`.
- **README samples are run, not written.** Every code block in `README.md`
  and the output under it came from a scratch project with the packed
  tarball installed (`npm pack`, `npm install <tarball>`, `tsc`, `node`).
  Run them again when the output of `alignPedigree` or the API changes. The
  README ships in the tarball, so it cannot link to `claude/` for anything
  it needs.
- **Licence**: `GPL-3.0-or-later`, with the GPL 3 text in this directory's
  own `LICENSE` (committed; npm only packs a licence from the package
  directory). The rest of the repository is `AGPL-3.0-or-later`; the engine
  is GPL so that companies that refuse AGPL dependencies can still use it,
  and a web app that bundles it still distributes it, so the source must be
  offered either way (the maintainer's choice, #196). kinship2 is GPL (>= 2);
  the port is used under GPL 3, and the editor combines it with its AGPL 3
  code under section 13 of both licences. A more permissive licence is not
  possible for the ported code.
- **Renaming the package** (the scope is the maintainer's choice): change
  `name` in `package.json`, then the same string in `frontend/package.json`
  (dependency), the three aliases above,
  `frontend/scripts/browser/worktree.mjs`, the imports under `frontend/src`
  (`grep -rl "@pedigree-editor/layout-engine" frontend/src | xargs sed -i
  "s#@pedigree-editor/layout-engine#NEW#g"`), `README.md`, `CHANGELOG.md`,
  this file and `frontend/AGENTS.md`, and run `npm install` to rewrite
  `package-lock.json`.

### Releasing

Done by the maintainer, by hand. Nothing in CI publishes.

1. Once only: the scope must exist on npm. Sign in at npmjs.com and create
   the organisation `pedigree-editor` (Add Organization, the free plan for
   public packages), or rename the package to a scope you already own.
   `npm login` on the machine you publish from.
2. Set the version in `layout-engine/package.json`
   (`npm -w layout-engine version <patch|minor|major> --no-git-tag-version`,
   which also updates `package-lock.json`) and add its section to
   `CHANGELOG.md`. Commit.
3. Check: `npm -w layout-engine run test`, `npm -w frontend run typecheck`,
   `npm -w frontend run test`.
4. Look at what would be published:
   `npm -w layout-engine publish --dry-run`. Expect 40 files and about
   76 kB packed, all under `dist/` apart from the README, changelog, licence and
   `package.json`.
5. Publish: `npm -w layout-engine publish`. `publishConfig.access` is
   already `public`, which a scoped package needs. npm asks for the one-time
   password.
6. Tag the commit `layout-engine-v<version>` and push the tag.

Provenance (a signed statement on npmjs.com that the tarball was built from
this repository at that commit) needs the publish to run in GitHub Actions:
a workflow triggered by hand or by the tag, with `permissions: id-token:
write`, running `npm ci` and `npm -w layout-engine publish --provenance`,
authenticated by npm trusted publishing (set on the package's npmjs.com
settings page after the first release, so no token is stored) or an
`NPM_TOKEN` secret. Worth adding after the first manual release; there is no
such workflow yet, on purpose.

## Testing

```
npm -w layout-engine run test
npm -w layout-engine run typecheck   # src and tests (tsconfig.test.json)
```

Tests live in `tests/` (not `src/__tests__`). `tests/fixtures/samplePed.ts` is
the kinship2 `sample.ped` reference family, the standard benchmark for layout
correctness. `all_examples_inspection.test.ts` holds invariants (no overlap,
bar between the rows, couple lines meet their symbols) over a set of families.
