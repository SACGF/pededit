#!/usr/bin/env node
// Open the landing page and the editor as an emulated phone (touch, mobile
// viewport, phone pixel ratio and user agent) and check what a phone must be
// able to do with a pedigree link (#169): no sideways page scroll, the chart
// fitted and not covered, one-finger pan, pinch zoom, tap to select, the
// Person tab and its buttons, More options from the sheet. A phone on its
// side has the panel beside the chart instead of a sheet (#255), and gets
// those checks in place of the sheet's.
//
// This is chromium pretending: it has no Safari, no real fingers, no on-screen
// keyboard and no browser bars. A clean report means "nothing is broken that
// emulation can show", not "it works on a phone".
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE, FRONTEND_DIR, closeBrowser, main, parseArgs, parseViewport, launchBrowser, newContext,
  assertServerUp, loadFixture, openPage, resolveFindings, resolveTarget, servedInfo, servedLines, displayPath, UsageError,
  baseUrl, errorLines,
} from "./harness.mjs";

const DEVICE_PIXEL_RATIO = 3;

const HELP = `usage: node frontend/scripts/browser/phone.mjs [--fixture SPEC ...] [--viewport WxH ...]

Checks the landing page and the editor in an emulated phone: touch events, a
mobile viewport, device pixel ratio ${DEVICE_PIXEL_RATIO} and a phone user agent.

  --fixture SPEC      Pedigree to open in the editor (repeatable). Default:
                      example:0 (4 people) and "example:House Targaryen" (96).
  --viewport WxH      Screen size in CSS pixels (repeatable). Default: 390x844,
                      360x640 and 844x390 (a phone on its side).
  --no-landing        Skip the landing page.
  --out-dir DIR       Where the screenshots go (default
                      frontend/test-output/browser/phone/).
  --verbose           Print the checks that passed too.

Prints one line per page, then each failed check. Exits 0 when every check
passed, 1 otherwise, 2 on usage errors.

Emulation is not a phone. It cannot show iOS Safari, a finger's size, the
on-screen keyboard, the browser's own bars or real speed: those need a person
with a phone (#169).

SPEC is example:N, example:LABEL, fixture:SLUG, a .ped file or a pedigree
.json, as in the other tools. Pages are opened on ${DEFAULT_BASE} (PEDEDIT_BASE).`;

const USER_AGENT = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const DEFAULT_VIEWPORTS = ["390x844", "360x640", "844x390"];
const DEFAULT_FIXTURES = ["example:0", "example:House Targaryen"];
/** The chart must keep at least this share of the screen with the panels closed. */
const MIN_CANVAS_SHARE = 0.5;
/** The smallest button a finger hits reliably, CSS pixels: 44 tall is the usual guideline. */
const MIN_TAP_HEIGHT = 44, MIN_TAP_WIDTH = 40;
/** A panel or sidebar counts as open with this much of its height on the screen; a menu with MENU_SHOWN. */
const PANEL_SHOWN = 80, MENU_SHOWN = 60;
/** Slack for sizes and edges that the browser rounds to whole pixels. */
const ROUNDING = 1;

// Waits, ms.
/** After a tap, for the page to answer. */
const TAP_SETTLE = 400;
/** After a tap or key that edits the pedigree or swaps the view, which redraws the chart. */
const REDRAW_SETTLE = 600;
/** After the tap that opens the More options menu. */
const MENU_OPEN_SETTLE = 500;
/** After a menu or the sidebar opens or closes, or the page zooms. */
const BRIEF_SETTLE = 300;
/** Between two touch moves of a gesture: one frame at 60 a second. */
const FRAME = 16;

// Gestures, CSS pixels.
/** A finger's contact radius, as the touch events report it. */
const TOUCH_RADIUS = 8;
/** A phone on its side: the shut panel's rail is this wide, the open one at least MIN_SIDE_PANEL_WIDTH. */
const RAIL_WIDTH = 48, MIN_SIDE_PANEL_WIDTH = 300;
/** How far the sheet's handle is swiped, and the least the sheet must grow for a swipe up. */
const HANDLE_SWIPE = 80, MIN_SHEET_GROWTH = 40;
/** A one-finger drag of the canvas, and how far from it the canvas may end up. */
const PAN = { dx: 70, dy: 50 }, PAN_TOLERANCE = 6;
/** A swipe of the U-shape view. */
const U_SWIPE = { dx: 40, dy: -30 };
/** Two fingers apart and together: a pinch between them changes the zoom by their ratio. */
const WIDE_GAP = 180, NARROW_GAP = 60;
/** A pinch may leave the zoom this far from expected, as a share of it. */
const ZOOM_TOLERANCE = 0.1;
/** Two zooms closer than this are the same zoom. */
const ZOOM_EPSILON = 1e-6;
/** A small pinch with one finger on a person: the fingers start and end this far apart. */
const PERSON_PINCH_GAP = 120, PERSON_PINCH_CLOSED_GAP = 100;
/** The pinch on the page zoom notice, wide to nearly shut, and how many it may take. */
const NOTICE_PINCH = { from: 200, to: 20 }, NOTICE_PINCHES = 3;
/** The page counts as zoomed in above ZOOMED_PAGE, and as back to normal at PAGE_AT_REST or less (PageZoomNotice.tsx hides at the same scale). */
const ZOOMED_PAGE = 1.2, PAGE_AT_REST = 1.01;
/** A tap this far inside the right edge of the screen is outside the open sidebar. */
const OUTSIDE_SIDEBAR_INSET = 10;

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const pct = n => `${Math.round(n * 100)}%`;

/** Page state the checks read: sizes, scroll, the canvas and what is drawn on it. */
function measure(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const doc = document.documentElement;
    const flow = document.querySelector(".react-flow");
    const viewport = document.querySelector(".react-flow__viewport");
    let transform = null;
    if (viewport) {
      const m = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
      transform = { x: m.e, y: m.f, zoom: m.a };
    }
    const people = [...document.querySelectorAll("[data-individual-id]")].map(el => ({ id: el.getAttribute("data-individual-id"), ...box(el) }));
    return {
      vw, vh,
      meta: document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? null,
      scrollWidth: Math.max(doc.scrollWidth, document.body.scrollWidth),
      scroll: { x: window.scrollX, y: window.scrollY },
      pageScale: window.visualViewport?.scale ?? 1,
      canvas: box(flow),
      transform,
      people,
      selected: window.__pededit?.usePedigreeStore.getState().selectedIds ?? null,
    };
  });
}

/** Centre of the first visible element matching `selector` (a playwright selector), with why it cannot be tapped when it cannot. */
function tappable(page, selector) {
  return page.locator(selector).evaluateAll(all => {
    const visible = all.filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    });
    if (!visible.length) return { problem: "not on the page" };
    const el = visible[0];
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const size = { w: Math.round(r.width), h: Math.round(r.height) };
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return { problem: `off the screen (at ${Math.round(x)},${Math.round(y)})`, size };
    if (el.disabled) return { problem: "disabled", size };
    const top = document.elementFromPoint(x, y);
    if (top && !el.contains(top) && !top.contains(el)) {
      const name = top.getAttribute("data-testid") ?? top.className?.toString().split(" ")[0] ?? top.tagName;
      return { problem: `covered by ${top.tagName.toLowerCase()}${name ? `.${name}` : ""}`, size };
    }
    return { x, y, size };
  });
}

/** Is one element matching `selector` drawn inside the screen, at least `minHeight` tall? */
function onScreen(page, selector, minHeight = 1) {
  return page.locator(selector).evaluateAll((all, minHeight) => all.some(el => {
    const r = el.getBoundingClientRect();
    const visibleHeight = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    const visibleWidth = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
    return visibleHeight >= minHeight && visibleWidth > 0 && getComputedStyle(el).visibility !== "hidden";
  }), minHeight);
}

/** A point of the bare canvas with room to drag from it by dx,dy. */
function blankCanvasPoint(page, dx, dy) {
  return page.evaluate(({ dx, dy }) => {
    const flow = document.querySelector(".react-flow");
    if (!flow) return null;
    const r = flow.getBoundingClientRect();
    const bare = (x, y) => document.elementFromPoint(x, y)?.classList.contains("react-flow__pane");
    for (let fy = 0.3; fy < 0.75; fy += 0.05) {
      for (let fx = 0.15; fx < 0.7; fx += 0.05) {
        const x = Math.round(r.x + r.width * fx), y = Math.round(r.y + r.height * fy);
        if (bare(x, y) && bare(x + dx, y + dy)) return { x, y };
      }
    }
    return null;
  }, { dx, dy });
}

/**
 * Wait between gestures. d3-zoom (under React Flow) takes a touch that starts
 * within 500 ms of the last one for the second half of a double tap, and
 * zooms instead of panning.
 */
const GESTURE_GAP = 700;
/** The canvas's zoom limits: MIN_ZOOM in PedigreeCanvas.tsx and React Flow's default maxZoom. */
const MIN_ZOOM = 0.1, MAX_ZOOM = 2;

/** Touch gestures through the DevTools protocol: playwright's own touchscreen only taps. */
async function touch(cdp, type, points) {
  await cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: points.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i, radiusX: TOUCH_RADIUS, radiusY: TOUCH_RADIUS, force: 1 })),
  });
}

async function swipe(page, cdp, from, dx, dy) {
  const steps = 8;
  await touch(cdp, "touchStart", [from]);
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, "touchMove", [{ x: from.x + dx * i / steps, y: from.y + dy * i / steps }]);
    await page.waitForTimeout(FRAME);
  }
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(GESTURE_GAP);
}

async function pinch(page, cdp, centre, fromGap, toGap) {
  const steps = 10;
  const pair = gap => [{ x: centre.x - gap / 2, y: centre.y }, { x: centre.x + gap / 2, y: centre.y }];
  await touch(cdp, "touchStart", pair(fromGap));
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, "touchMove", pair(fromGap + (toGap - fromGap) * i / steps));
    await page.waitForTimeout(FRAME);
  }
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(GESTURE_GAP);
}

/** Collects one page's checks: { what, ok, detail }. */
function makeReport(name) {
  const checks = [];
  const notes = [];
  return {
    name, checks, notes,
    check(ok, what, detail = "") { checks.push({ ok: !!ok, what, detail }); return !!ok; },
    note(text) { notes.push(text); },
  };
}

function commonChecks(r, m) {
  r.check(/width=device-width/.test(m.meta ?? ""), "the viewport meta tag sets width=device-width", `content="${m.meta}"`);
  r.check(m.scrollWidth <= m.vw + ROUNDING, "no sideways page scroll", `the page is ${m.scrollWidth} px wide on a ${m.vw} px screen`);
}

function jsChecks(r, findings) {
  const lines = errorLines(findings, { warnings: true, requests: true });
  r.check(lines.length === 0, "no JavaScript errors or warnings", lines.join("; "));
}

async function checkLanding(context, base, flags, shotPath) {
  const r = makeReport("landing page");
  const run = await openPage(context, { url: resolveTarget("/", { allowRemote: flags["allow-remote"] }), flags });
  const { page } = run;
  await page.screenshot({ path: shotPath });
  const m = await measure(page);
  commonChecks(r, m);
  const create = await tappable(page, 'button:has-text("Create blank pedigree")');
  r.check(!create.problem, "\"Create blank pedigree\" is on the first screen and can be tapped", create.problem);
  await resolveFindings(run.findings);
  jsChecks(r, run.findings);
  await page.close();
  return r;
}

/** Tap a point (from tappable) and wait `ms` for the page to answer. */
async function tapAndSettle(page, at, ms = TAP_SETTLE) {
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(ms);
}

/** Tap the element matching `selector` when it can be tapped. Returns tappable's answer. */
async function tapOn(page, selector, ms = TAP_SETTLE) {
  const at = await tappable(page, selector);
  if (!at.problem) await tapAndSettle(page, at, ms);
  return at;
}

/**
 * What shuts the open panel: the sheet's close button, or on a phone on its
 * side (no sheet, no button) the open tab.
 */
const SHUT_PANEL = '[data-testid="panel-toggle"], [role="tab"][aria-selected="true"]';

/** A phone on its side: the side panel beside the chart (`side:` in index.css). */
const SIDE_PANEL_MEDIA = "(max-width: 1023px) and (orientation: landscape) and (max-height: 500px)";
const isSide = page => page.evaluate(q => matchMedia(q).matches, SIDE_PANEL_MEDIA);

/**
 * Shut the panel, when `onlyIfPersonShown` only while the person's fields
 * are on the screen.
 */
async function shutSheet(page, { onlyIfPersonShown = false } = {}) {
  const toggle = await tappable(page, SHUT_PANEL);
  if (!toggle.problem && (!onlyIfPersonShown || await onScreen(page, '[data-testid="panel-person"]'))) await page.touchscreen.tap(toggle.x, toggle.y);
  await page.waitForTimeout(TAP_SETTLE);
}

/** The person panel is gone and the chart has its share of the screen back. */
async function panelShut(page) {
  const after = await measure(page);
  const shareAfter = after.canvas ? (after.canvas.w * after.canvas.h) / (after.vw * after.vh) : 0;
  return !(await onScreen(page, '[data-testid="panel-person"]')) && shareAfter >= MIN_CANVAS_SHARE;
}

/** Is the person with this id drawn inside the canvas? Null when they or the canvas are not drawn. */
function personInView(page, id) {
  return page.evaluate(id => {
    const el = [...document.querySelectorAll("[data-individual-id]")].find(e => e.getAttribute("data-individual-id") === id);
    const flow = document.querySelector(".react-flow")?.getBoundingClientRect();
    if (!el || !flow) return null;
    const b = el.getBoundingClientRect();
    return { inView: b.top >= flow.top && b.bottom <= flow.bottom && b.left >= flow.left && b.right <= flow.right, person: `${Math.round(b.top)} to ${Math.round(b.bottom)}`, canvas: `${Math.round(flow.top)} to ${Math.round(flow.bottom)}` };
  }, id);
}

const personSelector = id => `[data-individual-id="${CSS_ESCAPE(id)}"]`;

async function checkEditor(context, base, spec, flags, shotBase) {
  const r = makeReport(`editor, ${spec}`);
  const fixture = await loadFixture(spec, context, base);
  const run = await openPage(context, { url: resolveTarget("/p/fixture", { allowRemote: flags["allow-remote"] }), fixture, flags });
  const { page } = run;
  const s = { r, page, cdp: await context.newCDPSession(page), shotBase, side: await isSide(page) };
  await page.screenshot({ path: `${shotBase}.png` });

  const { m, inside } = await checkDisplay(s);
  const person = inside[0] ?? m.people[0];
  const personSel = person ? personSelector(person.id) : null;
  const selected = await checkTapSelects(s, person, personSel);
  const paneClosed = await checkPersonTab(s, selected);
  await checkTabBar(s, paneClosed);
  if (s.side) await checkSidePanel(s, personSel);
  else await checkSheetHandle(s, person, personSel);
  await checkSheetActions(s, personSel, selected);
  await checkPersonKeptInView(s, inside);
  await checkToolbar(s);
  await checkSidebar(s, m);
  const after = await checkPanAndPinch(s);
  await checkPageZoom(s, after, m);
  await checkUShapeView(s);

  await resolveFindings(run.findings);
  jsChecks(r, run.findings);
  await page.close();
  return r;
}

/** What the screen shows as the link opens. Returns the measure and the people inside the canvas. */
async function checkDisplay({ r, page }) {
  const m = await measure(page);
  commonChecks(r, m);
  const share = m.canvas ? (m.canvas.w * m.canvas.h) / (m.vw * m.vh) : 0;
  r.check(share >= MIN_CANVAS_SHARE, `the chart keeps at least ${pct(MIN_CANVAS_SHARE)} of the screen`,
    m.canvas ? `the canvas is ${Math.round(m.canvas.w)}x${Math.round(m.canvas.h)}, ${pct(share)} of ${m.vw}x${m.vh}` : "there is no canvas");
  if (m.canvas) r.note(`canvas ${Math.round(m.canvas.w)}x${Math.round(m.canvas.h)} (${pct(share)} of the screen), the toolbar and panels take the rest`);
  const c = m.canvas;
  const inside = c ? m.people.filter(p => p.w > 0 && p.x >= c.x - ROUNDING && p.y >= c.y - ROUNDING && p.x + p.w <= c.x + c.w + ROUNDING && p.y + p.h <= c.y + c.h + ROUNDING) : [];
  r.check(m.people.length > 0 && inside.length === m.people.length, "the whole chart is in view on open",
    `${inside.length} of ${m.people.length} people are inside the canvas`);
  if (m.people.length && m.transform) r.note(`fitted at zoom ${m.transform.zoom.toFixed(2)}: a symbol is ${Math.round(m.people[0].w)} px across`);
  return { m, inside };
}

/** A tap selects the person. Returns whether it did. */
async function checkTapSelects({ r, page }, person, personSel) {
  const at = personSel ? await tapOn(page, personSel) : { problem: "nobody is drawn" };
  const m = at.problem ? null : await measure(page);
  const selected = !at.problem && m.selected?.length === 1 && m.selected[0] === person.id;
  r.check(selected, "tapping a person selects them", at.problem ?? `selection is ${JSON.stringify(m.selected)}`);
  return selected;
}

/**
 * The tap opened the Person tab, its close button shuts it, the tab opens
 * it again and a tap on the empty canvas shuts it. Returns whether that
 * last tap shut it.
 */
async function checkPersonTab({ r, page, shotBase }, selected) {
  const opened = selected && await onScreen(page, '[data-testid="panel-person"]', PANEL_SHOWN);
  if (opened) await page.screenshot({ path: `${shotBase}.person.png` });
  r.check(opened, "tapping a person opens the Person tab", selected ? "the person's fields are not on the screen" : "nobody was selected");

  let at = opened ? await tapOn(page, SHUT_PANEL) : { problem: "it did not open" };
  const closed = !at.problem && await panelShut(page);
  r.check(closed, "the Person tab closes and gives the screen back to the chart", at.problem ? `its close button is ${at.problem}` : "the panel is still on the screen");

  at = closed ? await tapOn(page, '[data-testid="panel-tab-person"]') : { problem: "it did not close" };
  const reopened = !at.problem && await onScreen(page, '[data-testid="panel-person"]', PANEL_SHOWN);
  r.check(reopened, "the Person tab opens from its tab", at.problem ? `its tab is ${at.problem}` : "tapped the tab and the person's fields are not on the screen");

  let paneClosed = false;
  if (reopened) {
    const flow = await page.locator(".react-flow__pane").boundingBox();
    const spot = flow && await page.evaluate(({ x, y, w, h }) => {
      // An empty spot on the canvas: no person, line, pill or control under it.
      for (let fy = 0.1; fy < 0.95; fy += 0.05) for (let fx = 0.3; fx < 0.95; fx += 0.05) {
        const px = x + w * fx, py = y + h * fy;
        if (document.elementFromPoint(px, py)?.classList.contains("react-flow__pane")) return { x: px, y: py };
      }
      return null;
    }, { x: flow.x, y: flow.y, w: flow.width, h: flow.height });
    if (spot) {
      await tapAndSettle(page, spot);
      paneClosed = await panelShut(page);
    }
  }
  r.check(paneClosed, "a tap on the empty canvas closes the panel", reopened ? "the panel is still on the screen" : "it did not open again");
  return paneClosed;
}

/**
 * The bar along the bottom: both tabs big enough for a finger, Pedigree
 * opens with nobody selected, the open tab shuts the sheet, and Person with
 * nobody selected says what to do.
 */
async function checkTabBar({ r, page, shotBase, side }, paneClosed) {
  const barSizes = await page.locator('[role="tab"]').evaluateAll(all => all.map(b => { const q = b.getBoundingClientRect(); return { name: b.getAttribute("aria-label") ?? b.textContent.trim(), w: Math.round(q.width), h: Math.round(q.height), bottom: Math.round(window.innerHeight - q.bottom), right: Math.round(window.innerWidth - q.right) }; }));
  if (side) {
    // Shut, the tabs are a rail of icons down the right edge.
    r.check(barSizes.length === 2 && barSizes.every(b => b.h >= MIN_TAP_HEIGHT && b.w >= MIN_TAP_WIDTH && b.right <= ROUNDING && b.w <= RAIL_WIDTH + ROUNDING), `on its side, Person and Pedigree are a rail down the right edge, each at least ${MIN_TAP_WIDTH}x${MIN_TAP_HEIGHT} px`,
      barSizes.map(b => `${b.name}: ${b.w}x${b.h} px, ${b.right} px from the right`).join("; ") || "there are no tabs");
  } else {
    r.check(barSizes.length === 2 && barSizes.every(b => b.h >= MIN_TAP_HEIGHT && b.bottom <= ROUNDING), `Person and Pedigree are a bar along the bottom of the screen, at least ${MIN_TAP_HEIGHT} px tall`,
      barSizes.map(b => `${b.name}: ${b.h} px tall, ${b.bottom} px above the bottom`).join("; ") || "there are no tabs");
  }

  let at = paneClosed ? await tapOn(page, '[data-testid="panel-tab-pedigree"]') : { problem: "the panel did not close" };
  let pedigreeOpen = false, pedigreeShut = false;
  if (!at.problem) {
    pedigreeOpen = await onScreen(page, '[data-testid="panel-pedigree"]', PANEL_SHOWN);
    if (pedigreeOpen) await page.screenshot({ path: `${shotBase}.pedigree.png` });
    const again = await tappable(page, '[data-testid="panel-tab-pedigree"]');
    if (pedigreeOpen && !again.problem) {
      await tapAndSettle(page, again);
      pedigreeShut = await panelShut(page);
    }
  }
  r.check(pedigreeOpen, "the Pedigree tab opens with nobody selected", at.problem ? `its tab is ${at.problem}` : "tapped the tab and the legend is not on the screen");
  r.check(pedigreeShut, "tapping the open tab shuts the sheet", pedigreeOpen ? "the panel is still on the screen" : "it did not open");

  at = pedigreeShut ? await tapOn(page, '[data-testid="panel-tab-person"]') : { problem: "the panel did not close" };
  let nobody = false;
  if (!at.problem) {
    nobody = await onScreen(page, '[data-testid="panel-nobody"]');
    // The open tab, found again: on its side the tabs move when the panel opens.
    await tapOn(page, SHUT_PANEL);
  }
  r.check(nobody, "the Person tab with nobody selected says to tap a person", at.problem ? `its tab is ${at.problem}` : "the hint is not on the screen");
}

/**
 * A phone on its side: the open panel is a column beside the chart, the
 * chart keeps its height, there is no handle, shutting the panel gives the
 * chart the width back, and turning the phone upright and back keeps the
 * panel open on the same tab with the same person.
 */
async function checkSidePanel({ r, page, shotBase }, personSel) {
  const box = sel => page.locator(sel).first().boundingBox().catch(() => null);
  const shutCanvas = await box(".react-flow");
  const at = personSel ? await tapOn(page, personSel, GESTURE_GAP) : { problem: "nobody is drawn" };
  const panel = at.problem ? null : await box('[data-testid="panel-scroll"]');
  const openCanvas = at.problem ? null : await box(".react-flow");
  const vp = page.viewportSize();
  const beside = panel && openCanvas && panel.x >= openCanvas.x + openCanvas.width - ROUNDING
    && Math.abs(panel.x + panel.width - vp.width) <= ROUNDING && panel.width >= MIN_SIDE_PANEL_WIDTH;
  r.check(beside, `on its side, the open panel is a column at least ${MIN_SIDE_PANEL_WIDTH} px wide beside the chart`,
    at.problem ?? (panel && openCanvas ? `the panel is ${Math.round(panel.width)} px wide at x ${Math.round(panel.x)}, the canvas ends at ${Math.round(openCanvas.x + openCanvas.width)}` : "the panel is not on the screen"));
  r.check(shutCanvas && openCanvas && openCanvas.height >= shutCanvas.height - ROUNDING, "and the chart keeps its full height",
    shutCanvas && openCanvas ? `the canvas is ${Math.round(openCanvas.height)} px tall open, ${Math.round(shutCanvas.height)} px shut` : "the canvas was not measured");
  r.check(shutCanvas && openCanvas && shutCanvas.width > openCanvas.width + MIN_SIDE_PANEL_WIDTH / 2, "shut, the panel gives the chart its width back",
    shutCanvas && openCanvas ? `the canvas is ${Math.round(shutCanvas.width)} px wide shut, ${Math.round(openCanvas.width)} px open` : "the canvas was not measured");
  r.check(!at.problem && !(await onScreen(page, '[data-testid="panel-handle"]')), "there is no sheet handle", at.problem ?? "the handle is on the screen");
  if (panel) await page.screenshot({ path: `${shotBase}.side.png` });

  // Turn the phone upright and back with the panel open.
  let turned = null;
  if (panel) {
    const state = () => page.evaluate(() => ({
      tab: document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-testid") ?? null,
      selected: window.__pededit.usePedigreeStore.getState().selectedIds.join(","),
    }));
    const before = await state();
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(REDRAW_SETTLE);
    const upright = { ...(await state()), open: await onScreen(page, '[data-testid="panel-person"]', PANEL_SHOWN) };
    await page.setViewportSize(vp);
    await page.waitForTimeout(REDRAW_SETTLE);
    const back = { ...(await state()), open: await onScreen(page, '[data-testid="panel-person"]', PANEL_SHOWN) };
    turned = { before, upright, back };
  }
  const same = t => t && t.open && t.tab === turned.before.tab && t.selected === turned.before.selected;
  r.check(turned && same(turned.upright) && same(turned.back), "turning the phone upright and back keeps the panel open, its tab and the selection",
    turned ? `before ${JSON.stringify(turned.before)}, upright ${JSON.stringify(turned.upright)}, back ${JSON.stringify(turned.back)}` : "the panel did not open");
  await shutSheet(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(GESTURE_GAP);
}

/**
 * The sheet's handle: a swipe up makes it tall with the person still in
 * view in the strip of chart left, swipes down bring it to half and shut.
 */
async function checkSheetHandle({ r, page, cdp, shotBase }, person, personSel) {
  const sheetHeight = () => page.locator('[data-testid="panel-scroll"]').evaluate(el => Math.round(el.getBoundingClientRect().height)).catch(() => 0);
  let at = personSel ? await tapOn(page, personSel, GESTURE_GAP) : { problem: "nobody is drawn" };
  let tall = null, halfAgain = null, swipedShut = false;
  if (!at.problem) {
    const half = await sheetHeight();
    let handle = await tappable(page, '[data-testid="panel-handle"]');
    if (handle.problem) at = { problem: `the handle is ${handle.problem}` };
    else {
      await swipe(page, cdp, handle, 0, -HANDLE_SWIPE);
      tall = { half, full: await sheetHeight(), inView: !!(await personInView(page, person.id))?.inView };
      await page.screenshot({ path: `${shotBase}.tall.png` });
      handle = await tappable(page, '[data-testid="panel-handle"]');
      if (!handle.problem) {
        await swipe(page, cdp, handle, 0, HANDLE_SWIPE);
        halfAgain = await sheetHeight();
        handle = await tappable(page, '[data-testid="panel-handle"]');
        if (!handle.problem) {
          await swipe(page, cdp, handle, 0, HANDLE_SWIPE);
          swipedShut = await panelShut(page);
        }
      }
    }
  }
  r.check(tall && tall.full > tall.half + MIN_SHEET_GROWTH, "swiping the sheet's handle up makes the sheet taller", at.problem ?? (tall ? `it went from ${tall.half} to ${tall.full} px` : "the handle was not swiped"));
  r.check(tall?.inView, "the selected person is still in view above the tall sheet", tall ? "the person is outside the canvas" : "the sheet did not open");
  r.check(tall && halfAgain === tall.half && swipedShut, "swiping the handle down brings the sheet to half, then shuts it", tall ? `half is ${tall.half} px, after one swipe ${halfAgain} px, ${swipedShut ? "shut" : "not shut"} after two` : "the sheet did not open");
}

/**
 * The sheet starts with the hover pill's buttons, and the pill itself is
 * not shown: it would sit over the name of the person tapped. The person is
 * tapped again and the sheet shut, so it is opened from its tab.
 */
async function checkSheetActions({ r, page, shotBase }, personSel, selected) {
  const reselect = personSel ? await tapOn(page, personSel) : { problem: "nobody is drawn" };
  if (!reselect.problem) await shutSheet(page, { onlyIfPersonShown: true });

  const pillShown = await onScreen(page, '[data-testid="hover-pill"]');
  r.check(selected && !pillShown, "a tap does not show the hover pill", selected ? "the pill is on the screen" : "nobody was selected");
  const at = selected ? await tapOn(page, '[data-testid="panel-tab-person"]') : { problem: "nobody was selected" };
  let actions = null, added = null, menuOpen = false;
  if (!at.problem) {
    actions = await page.locator('[data-testid="person-actions"] button').evaluateAll(all => all.map(b => {
      const q = b.getBoundingClientRect();
      return { title: b.title, w: Math.round(q.width), h: Math.round(q.height), on: q.left >= 0 && q.right <= window.innerWidth + 0.5 && q.top >= 0 && q.bottom <= window.innerHeight, clipped: b.scrollWidth > b.clientWidth + 1 };
    }));
    await page.screenshot({ path: `${shotBase}.actions.png` });
    // Add son adds one person, and undo takes him away again.
    const count = () => page.evaluate(() => window.__pededit.pedigree().individuals.length);
    const son = await tappable(page, '[data-testid="person-actions"] button[title="Add son"]');
    if (!son.problem) {
      const before = await count();
      await tapAndSettle(page, son, REDRAW_SETTLE);
      added = (await count()) - before;
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(REDRAW_SETTLE);
    }
    const more = await tapOn(page, '[data-testid="person-actions"] button[title="More options"]', MENU_OPEN_SETTLE);
    if (!more.problem) {
      menuOpen = await onScreen(page, "[data-radix-popper-content-wrapper]", MENU_SHOWN);
      if (menuOpen) await page.screenshot({ path: `${shotBase}.menu.png` });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(BRIEF_SETTLE);
    }
  }
  const wantActions = ["Add parents", "Add son", "Add daughter", "Add child (unknown sex)", "Add sibling", "More options"];
  const badActions = actions ? [...wantActions.filter(w => !actions.some(b => b.title === w)).map(w => `${w}: missing`), ...actions.filter(b => !b.on || b.h < MIN_TAP_HEIGHT || b.w < MIN_TAP_WIDTH || b.clipped).map(b => `${b.title}: ${b.w}x${b.h}${b.on ? "" : ", off the screen"}${b.clipped ? ", label cut" : ""}`)] : ["the sheet did not open"];
  r.check(badActions.length === 0, "the Person tab starts with the pill's buttons, each big enough for a finger", at.problem ? `the Person tab is ${at.problem}` : badActions.join("; "));
  r.check(added === 1, "\"Add son\" in the sheet adds a person", added === null ? "the button could not be tapped" : `the number of people changed by ${added}`);
  r.check(menuOpen, "More options opens from the sheet", at.problem ? `the Person tab is ${at.problem}` : "tapped the button and no menu showed");
  // Shut the sheet, then clear the selection.
  await shutSheet(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(GESTURE_GAP);
}

/**
 * A tap opens the Person tab, a sheet over half the screen: the person
 * tapped must still be in view above it. The chart is fitted again first:
 * keeping people in view above the sheet has panned it.
 */
async function checkPersonKeptInView({ r, page, shotBase }, inside) {
  await tapOn(page, ".react-flow__controls-fitview", GESTURE_GAP);
  const lowest = inside.reduce((a, b) => (a && a.y >= b.y ? a : b), null);
  const at = lowest ? await tapOn(page, personSelector(lowest.id), GESTURE_GAP) : { problem: "nobody is drawn" };
  let kept = null;
  if (!at.problem) {
    kept = await personInView(page, lowest.id);
    await page.screenshot({ path: `${shotBase}.person-in-view.png` });
    await shutSheet(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(GESTURE_GAP);
  }
  r.check(kept?.inView, "the selected person stays in view when the Person tab opens", at.problem ?? (kept ? `the person is at y ${kept.person}, the canvas is ${kept.canvas}` : "the person is not drawn"));
}

/** The toolbar fits the screen, with the exports in one menu. */
async function checkToolbar({ r, page, shotBase }) {
  const barFit = await page.locator('[data-testid="toolbar"]').evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth })).catch(() => null);
  r.check(barFit && barFit.scroll <= barFit.client + ROUNDING, "the toolbar fits the screen without scrolling sideways", barFit ? `it is ${barFit.scroll} px wide in ${barFit.client} px` : "there is no toolbar");
  const at = await tapOn(page, '[data-testid="export-menu"]');
  let exportItems = [];
  if (!at.problem) {
    exportItems = await page.locator('[data-testid="export-menu-items"] button').evaluateAll(all => all.filter(b => {
      const q = b.getBoundingClientRect();
      return q.width > 0 && q.left >= 0 && q.right <= window.innerWidth && q.top >= 0 && q.bottom <= window.innerHeight;
    }).map(b => b.textContent.trim()));
    await page.screenshot({ path: `${shotBase}.export.png` });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(BRIEF_SETTLE);
  }
  const wantExports = ["PED", "CSV", "JSON", "SVG"];
  const missingExports = wantExports.filter(w => !exportItems.some(t => t.includes(w)));
  r.check(!at.problem && missingExports.length === 0, "the Export menu lists every export", at.problem ? `the Export button is ${at.problem}` : `missing: ${missingExports.join(", ")} (it lists ${exportItems.join(" | ") || "nothing"})`);
}

/** The left sidebar (home, Save) is behind the toolbar's menu button. */
async function checkSidebar({ r, page, shotBase }, m) {
  const at = await tapOn(page, '[data-testid="sidebar-toggle"]', BRIEF_SETTLE);
  let sidebar = false;
  if (!at.problem) {
    sidebar = await onScreen(page, '[data-testid="sidebar"]', PANEL_SHOWN);
    if (sidebar) await page.screenshot({ path: `${shotBase}.sidebar.png` });
    // Its help is worded for touch: no click, Shift, scroll wheel or right-click.
    const help = await page.locator('[data-testid="canvas-help"]').evaluate(el => el.innerText).catch(() => "");
    const mouseWords = (help.match(/\b(click|shift|scroll|right-click)\b/gi) ?? []);
    r.check(help.length > 0 && mouseWords.length === 0 && /tap/i.test(help), "\"Using the canvas\" is worded for touch", help ? `it says: ${[...new Set(mouseWords.map(w => w.toLowerCase()))].join(", ") || "nothing about tapping"}` : "the help is not shown");
    // Outside it, on the right edge of the screen.
    await tapAndSettle(page, { x: m.vw - OUTSIDE_SIDEBAR_INSET, y: m.vh / 2 }, BRIEF_SETTLE);
  }
  r.check(sidebar && !(await onScreen(page, '[data-testid="sidebar"]')), "the menu button opens the sidebar and a tap outside closes it",
    at.problem ? `the menu button is ${at.problem}` : sidebar ? "it stayed open" : "it did not open");
}

/**
 * One finger pans the canvas, not the page, also when it starts on a
 * person; two fingers zoom it. Returns the last measure.
 */
async function checkPanAndPinch({ r, page, cdp }) {
  const { dx: DX, dy: DY } = PAN;
  const dragged = async (from, what, missing) => {
    await page.waitForTimeout(GESTURE_GAP);
    const before = await measure(page);
    if (from) await swipe(page, cdp, from, DX, DY);
    const after = await measure(page);
    const moved = from && before.transform && after.transform
      ? { x: after.transform.x - before.transform.x, y: after.transform.y - before.transform.y } : null;
    r.check(moved && Math.abs(moved.x - DX) <= PAN_TOLERANCE && Math.abs(moved.y - DY) <= PAN_TOLERANCE && Math.abs(after.transform.zoom - before.transform.zoom) < ZOOM_EPSILON, what,
      !from ? missing : `dragged ${DX},${DY} and the canvas moved ${moved ? `${moved.x.toFixed(0)},${moved.y.toFixed(0)}` : "not at all"}`);
    return after;
  };
  await dragged(await blankCanvasPoint(page, DX, DY), "a one-finger drag pans the canvas", "no bare canvas to drag on");
  // On a big chart fitted to a phone most of the canvas is people, so a drag starts on one as often as not.
  // Whoever is on the screen now: keeping the selected person in view may have panned.
  let at = { problem: "nobody is on the screen" };
  for (const p of (await measure(page)).people) {
    const here = await tappable(page, personSelector(p.id));
    if (!here.problem) { at = here; break; }
  }
  await page.keyboard.press("Escape");
  let after = await dragged(at.problem ? null : at, "a drag that starts on a person pans too", `the person is ${at.problem}`);
  r.check(!at.problem && after.selected?.length === 0, "and selects nobody", at.problem ? `the person is ${at.problem}` : `selection is ${JSON.stringify(after.selected)}`);
  // Nor does a pinch with a finger on a person.
  at = { problem: "nobody is on the screen with room beside them" };
  for (const p of after.people) {
    const here = await tappable(page, personSelector(p.id));
    // The other finger on the bare canvas (see the pinch below for why).
    const bare = dx => page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.classList.contains("react-flow__pane"), { x: here.x + dx, y: here.y });
    const side = here.problem ? 0 : await bare(PERSON_PINCH_GAP) ? 1 : await bare(-PERSON_PINCH_GAP) ? -1 : 0;
    // Centred half the gap from the person, so that one finger starts on them.
    if (side) { at = { x: here.x + side * PERSON_PINCH_GAP / 2, y: here.y }; break; }
  }
  // A small pinch, so there is room to zoom out even near the smallest zoom, then back.
  let pinched = null;
  if (!at.problem) {
    await pinch(page, cdp, at, PERSON_PINCH_GAP, PERSON_PINCH_CLOSED_GAP);
    pinched = await measure(page);
    await pinch(page, cdp, at, PERSON_PINCH_CLOSED_GAP, PERSON_PINCH_GAP);
  }
  r.check(pinched && pinched.selected?.length === 0 && pinched.transform.zoom < after.transform.zoom - ZOOM_EPSILON, "a pinch with a finger on a person zooms and selects nobody",
    at.problem ? at.problem : `selection is ${JSON.stringify(pinched.selected)}, zoom ${after.transform.zoom.toFixed(2)} to ${pinched.transform.zoom.toFixed(2)}`);
  r.check(after.scroll.x === 0 && after.scroll.y === 0 && after.pageScale === 1, "and the page itself does not scroll or zoom",
    `scroll ${after.scroll.x},${after.scroll.y}, page zoom ${after.pageScale}`);

  // Two fingers zoom the canvas, not the page. In first: a small chart is
  // fitted near the largest zoom, where spreading has nowhere to go.
  // Both fingers start on the bare canvas: in this emulation a pinch with a
  // finger on a line does not zoom, and whether a phone does the same is
  // not known.
  // Where the four finger positions of the two pinches below are all bare.
  const fingerOffsets = [-WIDE_GAP / 2, -NARROW_GAP / 2, NARROW_GAP / 2, WIDE_GAP / 2];
  const centre = after.canvas ? await page.evaluate(({ x, y, w, h, fingerOffsets }) => {
    const bare = (px, py) => document.elementFromPoint(px, py)?.classList.contains("react-flow__pane");
    const mid = { x: x + w / 2, y: y + h / 2 };
    for (let d = 0; d < h / 2 - 20; d += 10) for (const py of [mid.y - d, mid.y + d]) {
      if (fingerOffsets.every(dx => bare(mid.x + dx, py))) return { x: mid.x, y: py };
    }
    return mid;
  }, { ...after.canvas, fingerOffsets }) : null;
  const zoomed = async (fromGap, toGap, what) => {
    const before = await measure(page);
    if (centre) await pinch(page, cdp, centre, fromGap, toGap);
    const now = await measure(page);
    const was = before.transform?.zoom ?? 0, is = now.transform?.zoom ?? 0;
    const expected = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, was * toGap / fromGap));
    r.check(centre && is !== was && Math.abs(is / expected - 1) < ZOOM_TOLERANCE, what,
      centre ? `moving two fingers from ${fromGap} to ${toGap} px apart took the zoom from ${was.toFixed(2)} to ${is.toFixed(2)}, expected ${expected.toFixed(2)}` : "there is no canvas");
    return now;
  };
  await zoomed(WIDE_GAP, NARROW_GAP, "a two-finger pinch zooms the canvas out");
  after = await zoomed(NARROW_GAP, WIDE_GAP, "and spreading them zooms back in");
  r.check(after.scroll.x === 0 && after.scroll.y === 0 && after.pageScale === 1, "and the browser does not zoom the page instead",
    `scroll ${after.scroll.x},${after.scroll.y}, page zoom ${after.pageScale}`);
  return after;
}

/**
 * Off the canvas the browser zooms the page, so small text can be
 * magnified (#193). The canvas keeps every touch for the chart, so while
 * the page is zoomed a notice says how to zoom it back out, and takes a
 * pinch itself.
 */
async function checkPageZoom({ r, page, cdp }, after, m) {
  const chartZoom = after.transform?.zoom;
  const bar = await page.locator('[data-testid="toolbar"]').boundingBox().catch(() => null);
  if (bar) await pinch(page, cdp, { x: m.vw / 2, y: bar.y + bar.height / 2 }, NARROW_GAP, WIDE_GAP);
  await page.waitForTimeout(BRIEF_SETTLE);
  let now = await measure(page);
  r.check(bar && now.pageScale > ZOOMED_PAGE && now.transform?.zoom === chartZoom, "a pinch on the toolbar zooms the page, not the chart",
    bar ? `page zoom ${now.pageScale.toFixed(2)}, chart zoom ${chartZoom?.toFixed(2)} to ${now.transform?.zoom?.toFixed(2)}` : "there is no toolbar");
  const zoomNotice = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="page-zoom-notice"]');
    if (!el) return null;
    const b = el.getBoundingClientRect(), vv = window.visualViewport;
    // Client rects are in layout pixels; on screen is what lies inside the visual viewport.
    const onScreen = b.left >= vv.offsetLeft - 1 && b.top >= vv.offsetTop - 1 && b.right <= vv.offsetLeft + vv.width + 1 && b.bottom <= vv.offsetTop + vv.height;
    return { text: el.textContent, onScreen };
  });
  r.check(zoomNotice?.onScreen && /zoom it back out/.test(zoomNotice.text), "while the page is zoomed a notice on screen says how to zoom back out",
    zoomNotice ? `the notice is ${zoomNotice.onScreen ? "on" : "off"} screen` : "no notice");
  for (let i = 0; zoomNotice && i < NOTICE_PINCHES && (await measure(page)).pageScale > PAGE_AT_REST; i++) {
    // The notice's centre in screen coordinates, for a pinch there.
    const at = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="page-zoom-notice"]');
      const b = el?.getBoundingClientRect(), vv = window.visualViewport;
      return b ? { x: (b.left + b.width / 2 - vv.offsetLeft) * vv.scale, y: (b.top + b.height / 2 - vv.offsetTop) * vv.scale } : null;
    });
    if (!at) break;
    await pinch(page, cdp, at, NOTICE_PINCH.from, NOTICE_PINCH.to);
    await page.waitForTimeout(BRIEF_SETTLE);
  }
  now = await measure(page);
  const shown = await page.locator('[data-testid="page-zoom-notice"]').count();
  r.check(zoomNotice && now.pageScale <= PAGE_AT_REST && shown === 0, "a pinch on the notice zooms the page back out, and the notice goes",
    `page zoom ${now.pageScale.toFixed(2)}, notice ${shown ? "still shown" : "gone"}`);
}

/**
 * The U-shape view by touch (#220): it is switched on from the Filter menu
 * (no room in the toolbar), a pinch zooms it, a swipe pans it, a tap selects
 * and opens the Person tab, and the banner's button goes back to the chart.
 */
async function checkUShapeView({ r, page, cdp, shotBase }) {
  const figureTransform = () => page.evaluate(() => {
    const el = document.querySelector("[data-u-shape-figure]");
    if (!el) return null;
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, zoom: m.a };
  });
  let at = await tapOn(page, '[data-testid="filter-menu"]');
  if (!at.problem) at = await tapOn(page, '[data-testid="u-shape-toggle"]', REDRAW_SETTLE);
  const before = await figureTransform();
  r.check(!at.problem && before, "the Filter menu turns on the U-shape view", at.problem ? `its switch is ${at.problem}` : "the U is not drawn");
  if (!before) return;
  await page.screenshot({ path: `${shotBase}.u-shape.png` });

  const box = await page.locator('[data-testid="u-shape-view"]').boundingBox();
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await pinch(page, cdp, centre, NARROW_GAP, WIDE_GAP);
  const pinched = await figureTransform();
  const spread = WIDE_GAP / NARROW_GAP;
  r.check(pinched && Math.abs(pinched.zoom / before.zoom - spread) < spread * ZOOM_TOLERANCE, "a pinch zooms the U",
    `the zoom went from ${before.zoom.toFixed(2)} to ${pinched?.zoom.toFixed(2)}, expected ${(before.zoom * spread).toFixed(2)}`);
  await swipe(page, cdp, centre, U_SWIPE.dx, U_SWIPE.dy);
  const swiped = await figureTransform();
  r.check(swiped && Math.abs(swiped.x - pinched.x - U_SWIPE.dx) <= PAN_TOLERANCE && Math.abs(swiped.y - pinched.y - U_SWIPE.dy) <= PAN_TOLERANCE && swiped.zoom === pinched.zoom, "a swipe pans the U",
    `it moved by ${(swiped.x - pinched.x).toFixed(0)},${(swiped.y - pinched.y).toFixed(0)} for a swipe of ${U_SWIPE.dx},${U_SWIPE.dy}`);

  const person = await page.evaluate(() => {
    const view = document.querySelector('[data-testid="u-shape-view"]').getBoundingClientRect();
    for (const g of document.querySelectorAll("[data-u-shape-figure] g[data-id]")) {
      const b = g.getBoundingClientRect();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      if (x > view.left + 20 && x < view.right - 20 && y > view.top + 60 && y < view.bottom - 20 && document.elementFromPoint(x, y)?.closest("[data-id]") === g) {
        return { id: g.getAttribute("data-id"), x, y };
      }
    }
    return null;
  });
  if (person) await tapAndSettle(page, person);
  const selected = person && (await measure(page)).selected?.[0] === person.id;
  r.check(selected, "tapping a person on the U selects them", person ? "they are not selected" : "nobody is on the screen to tap");
  r.check(selected && await onScreen(page, '[data-testid="panel-person"]', PANEL_SHOWN), "and opens the Person tab", "the person's fields are not on the screen");

  at = await tapOn(page, '[data-testid="u-shape-back"]');
  r.check(!at.problem && await page.locator(".react-flow").count() === 1, "the banner's button goes back to the chart", at.problem ? `the button is ${at.problem}` : "the chart is not back");
}

/** CSS.escape for the ids the fixtures use (node has no CSS global). */
function CSS_ESCAPE(id) {
  return String(id).replace(/["\\]/g, "\\$&");
}

await main(async () => {
  const { positional, flags } = parseArgs(process.argv.slice(2), {
    fixture: "multi", viewport: "multi", "no-landing": "bool", "out-dir": "string", verbose: "bool",
  }, { common: false });
  if (flags.help) { console.log(HELP); return 0; }
  if (positional.length) throw new UsageError("usage: phone.mjs takes no URL (it opens / and /p/fixture)");
  const viewports = (flags.viewport ?? DEFAULT_VIEWPORTS).map(spec => ({ spec, ...parseViewport(spec) }));
  const fixtures = flags.fixture ?? DEFAULT_FIXTURES;
  const base = baseUrl();
  await assertServerUp(base);
  const served = await servedInfo(base);
  const outDir = path.resolve(flags["out-dir"] ?? path.join(FRONTEND_DIR, "test-output", "browser", "phone"));
  mkdirSync(outDir, { recursive: true });

  for (const line of servedLines(served)) console.log(line);
  console.log(`phone: emulated in chromium (touch, mobile viewport, pixel ratio ${DEVICE_PIXEL_RATIO}). Not a phone: iOS Safari, finger size, the keyboard and speed need a real one.`);
  const reports = [];
  const browser = await launchBrowser();
  try {
    for (const v of viewports) {
      const context = await newContext(browser, {
        viewport: { width: v.width, height: v.height }, deviceScaleFactor: DEVICE_PIXEL_RATIO,
        device: { hasTouch: true, isMobile: true, userAgent: USER_AGENT },
      });
      const pages = [];
      if (!flags["no-landing"]) pages.push(() => checkLanding(context, base, flags, path.join(outDir, `${v.spec}-landing.png`)));
      for (const spec of fixtures) pages.push(() => checkEditor(context, base, spec, flags, path.join(outDir, `${v.spec}-${slug(spec)}`)));
      for (const open of pages) {
        const started = Date.now();
        const r = await open();
        const failed = r.checks.filter(c => !c.ok);
        reports.push(r);
        console.log(`${failed.length ? "FAIL" : "ok  "}  ${v.spec}  ${r.name}  (${r.checks.length - failed.length} of ${r.checks.length} checks, ${((Date.now() - started) / 1000).toFixed(1)} s)`);
        for (const c of r.checks) {
          if (!c.ok) console.log(`        FAIL  ${c.what}${c.detail ? `: ${c.detail}` : ""}`);
          else if (flags.verbose) console.log(`        ok    ${c.what}`);
        }
        if (flags.verbose || failed.length) for (const n of r.notes) console.log(`        note  ${n}`);
      }
      await context.close();
    }
  } finally {
    await closeBrowser(browser);
  }
  const bad = reports.filter(r => r.checks.some(c => !c.ok)).length;
  console.log(`screenshots: ${displayPath(outDir)}`);
  console.log(`phone: ${bad} of ${reports.length} page(s) failed`);
  return bad ? 1 : 0;
}, HELP);
