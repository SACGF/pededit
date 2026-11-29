// On a touch screen too big for the phone sheet there is no hover, so a tap
// on a person opens the hover pill and it stays while they are selected.
/** A tablet: touch, and wider than the 1024px below which the editor uses the phone sheet. */
const TABLET_VIEWPORT = { width: 1180, height: 820 };
/** A spot of empty canvas, in from the pane's top right corner, screen pixels. */
const EMPTY_SPOT = { fromRight: 80, fromTop: 40 };
/** After a tap, for the page to answer. */
const TAP_SETTLE_MS = 400;

export default {
  name: "touch-pill",
  about: "Tablet-sized touch screen: a tap opens the hover pill, a tap on the empty canvas closes it, selecting again without a tap leaves it shut",
  viewport: TABLET_VIEWPORT,
  device: { hasTouch: true },
  async run(t) {
    await t.openFixture("example:Three generations");
    const pills = () => t.eval(() => [...document.querySelectorAll('[data-testid="hover-pill"]')].filter(e => getComputedStyle(e).display !== "none").length);
    const selected = () => t.eval(() => window.__pededit.usePedigreeStore.getState().selectedIds);
    const tap = async box => { await t.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await t.sleep(TAP_SETTLE_MS); };

    t.equal(await pills(), 0, "no pill before a tap");
    await tap(await t.page.locator('[data-individual-id="g2a"] svg').first().boundingBox());
    t.equal(await selected(), ["g2a"], "a tap selects the person");
    t.equal(await pills(), 1, "and opens their hover pill");
    const pane = await t.page.locator(".react-flow__pane").boundingBox();
    await tap({ x: pane.x + pane.width - EMPTY_SPOT.fromRight, y: pane.y + EMPTY_SPOT.fromTop, width: 0, height: 0 });
    t.equal(await selected(), [], "a tap on the empty canvas selects nobody");
    t.equal(await pills(), 0, "and closes the pill");
    await t.eval(() => window.__pededit.usePedigreeStore.getState().setSelectedId("g2a"));
    await t.sleep(300);
    t.equal(await pills(), 0, "selected again without a tap, the pill stays shut");
  },
};
