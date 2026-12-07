// NSGC details with fields of their own (#112), set on the Person tab, drawn
// under the symbol, saved and reloaded.
const PERSON = '[data-testid="panel-person"]';

export default {
  name: "nsgc-details",
  about: "Person tab: a pregnancy's gestational age and LMP are drawn under the symbol, saved and there after a reload (#112)",
  async run(t) {
    const id = await t.openFixture("test-data/pedigrees/structure/cousin-couple.json");

    // A pregnancy: gestational age and LMP under the P.
    await t.click(t.person("z"));
    if (await t.count('[data-testid="more-details"]')) await t.click('[data-testid="more-details"]');
    await t.select(`${PERSON} select[aria-label="Pregnancy / loss"]`, "pregnancy");
    await t.fill(`${PERSON} input[aria-label="Gestational age"]`, "20 wk");
    await t.fill(`${PERSON} input[aria-label="Last menstrual period"]`, "2026-07-01");
    await t.press("Tab");
    const pick = i => ({ lifeStatus: i.lifeStatus, gestationalAge: i.gestationalAge, lmp: i.lmp });
    const want = { lifeStatus: "pregnancy", gestationalAge: "20 wk", lmp: "2026-07-01" };
    t.equal(pick(await t.individual("z")), want, "the store has the pregnancy, its gestational age and LMP");
    const drawn = await t.text(t.person("z"));
    t.match(drawn, /20 wk/, "the gestational age is drawn under the symbol");
    t.match(drawn, /LMP:\s*2026-07-01/, "and the LMP");

    await t.reload();
    t.equal(pick(await t.individual("z")), want, "after a reload it is all still there");
    t.equal(pick(await t.individual("z", (await t.stored(id)).data)), want, "and it is what the server holds");
    t.match(await t.text(t.person("z")), /20 wk/, "and drawn again");
  },
};
