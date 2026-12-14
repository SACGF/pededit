# U-shape (horseshoe) export, issue #2

Very wide pedigrees do not fit a journal figure. This export bends the pedigree
around a U so the widest generations run up both arms and around the curve.

It is an export option ("Render in U shape" in the export dialog) and a view in
the editor (the toolbar's "U-shape" button, #220), which draws this figure live
in place of the chart, to look at and select on. It never changes the chart's
layout or anything saved.

Code: `frontend/src/io/svg/uShapeExporter.ts`. Tests:
`frontend/src/io/svg/__tests__/uShapeExporter.test.ts`.

## Reference

The figure that prompted #2 is a FAME (familial adult myoclonic epilepsy)
family bent into a U: Corbett MA et al. (2019) "Intronic ATTTC repeat
expansions in STARD7 in familial adult myoclonic epilepsy linked to
chromosome 2", Nature Communications 10:4920,
https://doi.org/10.1038/s41467-019-12671-y, Supplementary Figure 2a
(Family 1). The image attached to #2 is the same family in another colouring.
The U-shape follows it. **The FAME figure is the spec, and this is a final
decision by the maintainer:** symbols turn rigidly with the curve, so a
tilted diamond that reads as a square is intended. Do not raise it again or
ask whether to go back to upright symbols.

- The founder sits at the bottom centre on the innermost track and each
  generation is one track further out. On the arms the family is an ordinary
  pedigree turned 90 degrees: siblings stacked, a generation per column.
- Everything about a person turns with the track: the outline (a square or
  diamond on a 45 degree stretch is simply drawn tilted), fills, slashes, the
  arrow, letters inside the symbol (pregnancy "P", "D", "S"), the "?" and
  "*" marks, the individual numbers under the symbol and the counts inside
  diamonds. Readers turn their heads. The one exception is the proband's
  "P", which stays upright: the proband and consultand arrows are read as
  marks laid over the chart, relative to the page.
- Text sits on the outward side of the symbol, along the line of descent.

Where it differs: the figure draws no partners (PedEdit draws them by
default; "Include married-in partners" off is the figure's form), puts its
generation numerals I to VI as column heads across the top (I in the
middle, VI at both edges), and has no flat bottom: the founder's track is a
plain semicircle.

## Looking at the output

This is a visual problem, so look at it. In the editor, the toolbar's
"U-shape" button draws it live. Without the editor, `eval.mjs` returns the
export and `shot.mjs` renders it in headless chromium (servers up, as in
`frontend/scripts/browser/README.md`):

    node frontend/scripts/browser/eval.mjs --fixture example:2 \
      '__pededit.exportSvg({ uShape: true })' | jq -r . > u.svg
    node frontend/scripts/browser/shot.mjs u.svg       # writes u.svg.png

Do not use ImageMagick to rasterise the
SVG. Its built-in renderer draws arcs and rotated groups wrongly, which makes a
correct layout look broken.

`src/fixtures/syntheticFamily.ts` generates seeded random families with
married-in partners, which is where the large test pedigrees come from.

## What is drawn

A descendant chart of one founder couple: the founders, their blood
descendants, and (by default) each descendant's partners, drawn beside them on
the same track. Each sibship hangs from the middle of its parents' couple
line, as in an ordinary pedigree. Ancestors and other relatives of a
married-in partner are not drawn. `layoutUShape()` reports who was omitted and
the dialog shows the count.

The founders are a founder couple whose line shows the proband if there is
one (as a descendant or as a descendant's partner), and otherwise the founder
couple with the most descendants.

"Include married-in partners" in the dialog (`uShapePartners`, default on)
switches partners off. Then only blood descendants are drawn, and children
hang from their blood parent's symbol. This is the compact form from the
original issue, for very wide families. Couples who are both blood relatives
are still drawn as couples.

At most two partners fit beside one symbol (one each side). Further
partnerships are omitted with their children and counted as omitted.

## How it works

It is an ordinary tidy tree in a bent coordinate system.

- `u` is position along the U. 0 is the bottom centre, negative runs up the left
  arm, positive up the right arm. It is distance along the founder track.
- `depth` is position across the U. Founders are on the innermost track. Each
  generation is one `ringGap` further out.

The U is a flat bottom of half-length `flat`, a quarter circle of radius `r0`
each side, and two vertical arms. The founders always stand on the flat, so
they are upright. If generation 1 is small (half-width up to `MAX_FLAT`) the
flat is made long enough for it too, so a small family reads like an ordinary
pedigree.

`trackPoint(u, offset)` maps that to x/y plus the outward normal. A sibship bar
or couple line is a path along a track (`trackPath`, true SVG arcs on the
curve, straight lines elsewhere). A descent line is a segment along the
normal. Symbols and labels are rotated so "down" points outward. Because lines
only run along tracks or straight across the gap between two tracks, they
cannot cross a symbol.

A tree node (`TNode`) is one blood individual plus the partners standing
beside them (`members`, with pixel offsets `dx` from the blood member). Each
partnership is a `Union` with its own children. `arrange()` decides who stands
on which side: male on the left for a single partner, first partnership on the
left for two.

Packing (`packSide`) works outward from the centre, one side at a time. Each
node goes as close to the centre as the previous node on its own track allows,
allowing for the partners on both. A couple sits over the middle of its
children. A person with two sibships stands over the boundary between them, so
neither descent line crosses the other sibship's bar. If a parent would land
on its neighbour, its children are pushed outward and re-packed. Spacing is
measured in real pixels on the node's own track (`advance`). Outer tracks are
longer around the curve, so the curve holds more of the outer generations,
which is where most of the people are.

What shape the figure takes (`build()`):

- Fan. If the family fits on a page (`FAN_MAX_WIDTH`) around the curve alone,
  with no arms, it is drawn that way with the founders at the bottom centre,
  however lopsided it is. `r0` grows until it fits. Sliding the founders to
  balance a small family only skews it.
- U. Otherwise it needs the arms. The founders stay at the bottom centre and
  their children are packed as one row, left to right, that slides along the
  U under them until both arms end at the same height. The founders' line of
  descent may land anywhere on the sibship bar, so a family whose one big
  branch hangs from one child wraps that branch round the bottom instead of
  pushing the founders up an arm (House Lannister). Only when the bar is too
  short to level the arms do the founders slide too, by what is still
  missing (House Targaryen, whose three children span 150px). Packing is not
  continuous in where the row starts (outer tracks change spacing on the
  curve, joins re-pack), so the slide takes a few steps of half the
  imbalance and keeps the most level; the arms can stay a little uneven.
  Level arms keep the figure compact, which is the point of the option.
  A founder with two sibships keeps the older way: the sibships are split
  either side of the founder and the founder slides along the U (`u0`,
  found by bisection), the split and the slide chosen together. `r0` grows
  until height / width is at most `TARGET_ASPECT` (1.35, a portrait page).

Label size drives spacing: more label lines widen `ringGap`, longer names widen
the slot along the track (capped at `MAX_SLOT`).

## Consanguinity

A child of two blood relatives hangs from whichever parent is closer to the
founders (the host). The couple is always drawn with a double line.

- Same track. `tryJoin()` reorders siblings up the tree so the two become
  neighbours facing each other with nobody between, and the couple line runs
  straight from one to the other (`Union.kind === "join"`). First cousins,
  double first cousins, siblings and half-siblings all come out this way. The
  reorder is undone if it would break an earlier join or there is no free
  side. This overrides the sibling order setting where it has to.
- Anything else (uncle and niece, or a join that was not possible). A second
  copy of the relative is drawn beside the host as a partner (`kind ===
  "dup"`), on the side nearer the original, and a thin dashed line links the
  two copies. On one track the link follows the track just inside the symbols.
  Across tracks it is a straight line drawn under the symbols. Copies are in
  `UShapeLayout.duplicates` and carry `data-dup-of` in the SVG. A married-in
  partner who has children with two people in the tree is handled the same way.

Details that keep joins clean: the descent line from a joined couple comes
down beyond the last child of the inner partner and before the first child of
the outer one. The founders' children are not split between two joined
partners if that would run the couple's sibship into another one. If there is
no clean split the whole family goes on one side.

## Consanguinity labels (#97, #109)

The text above a double line (`consanguinityLabelText`: the couple's own
text, or the named relationship with "Name consanguineous relationships"
on) is written along the line, between the two symbols, on the inward
side, rotated with the track like the names. Above the symbols there is no
room: the parents' sibship bar is 12px above the symbol tops and a dashed
link between copies runs 6px above them, so the label goes into the gap
between the partners instead, which is otherwise empty on the inward side.

- One line. The couple moves apart until it fits (`coupleGap`; a join gets
  the room from the packing, and `joinGap` when the two partners stand
  either side of the centre). A second line would reach the dashed link.
- On a curve the straight text is lifted by the sagitta of its half width,
  so its ends clear the line where it bends up towards them. `build` keeps
  the radius large enough (`labelRadius`) that the lifted label still
  stays under the dashed link along the track, and `coupleGap` leaves room
  for each symbol's inner top corner, which turns in on a curve.
- A dashed link straight across the tracks (a copy on another track) can
  cut through the gap, most often the link from one of the partners
  themselves. The label slides along the line to clear it; where no place
  is clear it is drawn on a white backing and the link passes behind it.

A partner's text wraps at the couple's spacing, short of the line of
descent between them, and text that a dashed link between copies crosses
is drawn on a white backing (#293).

`uShapeLint.ts` checks every label against everything drawn, in the label's
rotated frame, and every line of text beside a person against every line
drawn (`text-crossed`) (`lint.mjs --u-shape`, `uShapeLint.test.ts` over every
example, `test-data/ped/consanguineous` and random matings with long
labels).

## Founders with two partners

If a founder has children with a second partner, the founder is drawn between
both partners (spouse, shared parent, spouse) with each couple's children on
its own side of the U, under the middle of its own couple line. Only one extra
partnership is drawn. Children of any further partnerships of the founders are
omitted (and counted as omitted) rather than drawn under the wrong couple.

## Checking it

`node frontend/scripts/browser/lint.mjs --all-examples --u-shape` (and
`--all-fixtures`, `--all-test-data`) lints each U-shape export: its labels
against every line, symbol and text, and each person's text against every
line (`src/io/svg/uShapeLint.ts`).
`svgSnapshots.test.ts` compares the U-shape of every example and feature
fixture with a committed file, so a change in how one is drawn shows.

The test suite also lays out 80 random families with random matings between
blood relatives, with partners on and off, and checks that no symbols overlap
and no two sibship bars on a level run into each other.

## Fixed 2026-09-19

Numbering follows the list this section replaced.

1. Consanguineous matings below the founders were invisible. Now joined
   directly or drawn with a linked duplicate, see Consanguinity above. Every
   file in `test-data/ped/consanguineous/` shows its loop.
2. Married-in partners vanished, sometimes including a proband's parent. They
   are now drawn, and the root prefers the proband's line.
   `simple/three_generation.ped` now shows the mother. Still open: see below.
3. Lopsided small families came out as a skewed spiral with the founders up an
   arm. They are now fans under upright founders (`kinship2_sample` family 1).
4. Pedigrees with nobody to descend from drew one person. The dialog now
   disables the option for them and says why. It also states how many of how
   many individuals are left out.
5. Tilted founders in small figures. The flat bottom keeps the founders, and a
   small generation 1, upright.
6. The dangling `FAME_80237.ped` reference is gone from the render harness.

Earlier the same day: small families put one child on the left and every other
child on the right, and a founder's children by a second partner were drawn as
children of the first couple.

## Not done

Open items are tracked on GitHub issue #213.
