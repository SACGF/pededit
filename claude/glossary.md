# Glossary

One word per concept (#137). Read this before writing UI text, the guides,
an issue or a comment. The app's labels, the docs (`AGENTS.md` files,
`claude/*.md`) and new issues and comments use the "users see" word; code
keeps its own names. Old issues and commit messages stay as written.

| Concept | Users see | Code | Avoid |
|---|---|---|---|
| Everything the Conditions and tags dialog defines | "Conditions and tags" (`CONDITIONS_AND_TAGS`): the dialog, the legend header, the Person tab section, the more menu section while the only condition is listed there | `Tag`, `Pedigree.tags`, `TagsDialog` | "Tags" for the whole list |
| Condition: a section of the symbol meaning affected with it | "condition"; "Affected with X", "Carrier of X", "X carrier" | a `Tag` with `style: "quadrant"` that is not a trait (`isConditionTag`, `conditionTags`), affected in `Individual.tags`, carrier in `Individual.carrierTags` | "quadrant tag", "condition tag" (outside code), "disease" |
| Trait: a coloured section that never means affected | "trait" | `Tag.kind: "trait"` | calling it a condition |
| Tag: anything defined that is not a condition | "tag": a trait, a dot tag or a text tag; the more menu's "Tags" once conditions have their own section | `Tag` | "tag" for a condition |
| Section: the part of the symbol a condition or trait fills | "section", named as drawn: "whole symbol", "left half", "upper left" | `style: "quadrant"`, `sectionInfo`, `Sector` | "quadrant" or "quarter" except for a quarter actually drawn |
| Dot tag, text tag | "dot", "text"; text tags carry a short abbreviation | `style: "dot"`, `style: "text"`, `Tag.abbrev` | |
| Affected or a carrier with no condition recorded | "Affected", "Carrier"; with two or more conditions "Affected (condition not recorded)", "Carrier (condition not recorded)" | the plain flags `Individual.affected`, `Individual.carrier` (`plainAffected`, `plainCarrier`) | "plain" in the UI |
| Affected at all | "affected" | `isAffected` (the flag or any condition) | reading `Individual.affected` for it |
| The chart's key in the app | "legend", on the Pedigree tab | `Legend.tsx`, rows from `keyRows(pedigree, "legend")` | "key" |
| The chart's key in SVG/PNG/PDF exports | "key" (NSGC's word) | `<g class="pedigree-key">`, `pedigree/exportKey.tsx`, rows from `keyRows(pedigree, "export")` | "legend" |
| Drawing conditions and tags in colour or black and white | Settings "Conditions and tags drawn in": Colour / Black and white patterns | `canvasSettings.tagFills`, `"monochrome"` | "Tag fills" |
| A signed-in user's saved conditions and tags | "My library", in the Conditions and tags dialog | `TagPreset`, `/api/tag-presets/` | "tag library" |
| A pedigree's figure kept by the server at a short link (#280) | "published image"; "Publish image", "Update image", "Unpublish" in the export dialog's "Image link" | `PublishedImage`, `/api/pedigrees/<id>/image/`, `/api/images/<token>.<ext>` | "upload", "hosted image" |
| A pedigree kept in the browser and never sent to the server (#256) | "In this browser only", "In this tab only" (the home page's "Where to keep it", beside "On the server"; the home page list; the Pedigree tab's "Where it is kept"); "Remove from the server" and "Save to the server" to move one | `useAppStore.device`, `store/devicePedigrees.ts`, `/local/<id>` | "on this device", "offline", "local" |
| A person on the chart | "person", "people" | `Individual` | "individual" in UI text |
| The side panel's tabs (#135) | "Person tab" (the selected person, their couples, or the batch panel for several, when the tab's label reads "People (3)", with how many), "Pedigree tab" (chart title, clinical details, legend), "Text tab" (the pedigree as PED text, from 1024px up, #218) | `EditPanel.tsx`, `PanelTab` | "edit panel" |
| The menu on a person or couple line (the ⋯ button or right-click) | "More options" | `MoreMenu.tsx`; "the more menu" in docs | |
| Who the family was ascertained through; who seeks counselling | "proband" (arrow with P), "consultand" (arrow without P) | `Individual.proband`, `Individual.consultand`, `pedigree/proband.ts` | "patient" ("index case" only as the legend's gloss) |
| A check the editor flags (#116) | "problem", "N problems" | `Problem`, `RULES` in `pedigree/validation.ts`, severity `"warning"` or `"error"` | "error" for all of them |

## Parts of the screen

What each part of the editor is called, and what the maintainer or a tester
may call it. Use the first column when replying, so it is clear which part
is meant. Add a row or a phrase when feedback uses a new one.

| Part | Where it is and how it appears | May be called | Code |
|---|---|---|---|
| Side panel | The column down the right with the Person, Pedigree and Text tabs; a sheet at the bottom on a phone | "right bar", "right panel", "right sidebar" | `components/EditPanel.tsx` |
| Person tab | In the side panel, after clicking a person: their name, sex, status, dates and so on. "People (3)" with several selected | "person menu", "person bar", "right person bar", "the menu on the right" | `components/panel/PersonForm.tsx`; several: `components/SelectionPanel.tsx` |
| Pedigree tab | In the side panel: name, chart title, clinical details, legend | "pedigree menu", "legend panel" | `components/panel/PedigreeTab.tsx` |
| Right-click menu | The pop-up list at the cursor after right-clicking a person or couple line. Never "person menu" in a reply | "context menu", "popup menu" | `pedigree/CanvasContextMenu.tsx` |
| More options (the more menu) | The same list for a person, opened by "···" on the hover pill or "More" on the Person tab (phone, U-shape view, several selected); a couple's by "More" beside the partner on the Person tab | "dots menu", "three dots" | `pedigree/nodes/MoreMenu.tsx`, `CoupleMenuItems.tsx` |
| Hover pill | The small rounded row of buttons under a person when the mouse is over them | "hover menu", "hover toolbar", "the little buttons" | `pedigree/nodes/HoverPill.tsx` |
| Toolbar | The row along the top: add a person, undo, Filter, U-shape, Export, Settings | "top bar", "top menu" | `components/Toolbar.tsx` |
| Left sidebar | The column down the left: sign in, read-only link, "Using the canvas" | "left bar", "left menu" | `components/CanvasSidebar.tsx` |
| Canvas | The middle, where the pedigree is drawn | "chart", "drawing area" | `pedigree/PedigreeCanvas.tsx` |
| Chip over the canvas | The small notice at the top of the canvas for a filter or hidden people, which clears it when clicked | "banner", "notice" | `pedigree/FilterBanner.tsx` |
