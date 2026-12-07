// NSGC details with fields of their own (#112), set on the Person tab, drawn
// under the symbol, saved and reloaded.
const PERSON = '[data-testid="panel-person"]';

/** Open the Person tab's folded fields (pregnancy, karyotype, adoption...) when they are folded. */
async function openDetails(t) {
  if (await t.count('[data-testid="more-details"]')) await t.click('[data-testid="more-details"]');
}

export default {
  name: "nsgc-details",
  about: "Person tab: a pregnancy's gestational age and LMP and anyone's karyotype are drawn under the symbol, saved and there after a reload (#112)",
  async run(t) {
    const id = await t.openFixture("test-data/pedigrees/structure/cousin-couple.json");

    // A pregnancy: gestational age, LMP and karyotype under the P.
    await t.click(t.person("z"));
    await openDetails(t);
    await t.select(`${PERSON} select[aria-label="Pregnancy / loss"]`, "pregnancy");
    await t.fill(`${PERSON} input[aria-label="Gestational age"]`, "20 wk");
    await t.fill(`${PERSON} input[aria-label="Last menstrual period"]`, "2026-07-01");
    await t.fill(`${PERSON} input[aria-label="Karyotype"]`, "47,XY,+21");
    await t.press("Tab");
    // A karyotype under someone born.
    await t.click(t.person("k2"));
    await openDetails(t);
    await t.fill(`${PERSON} input[aria-label="Karyotype"]`, "45,X");
    await t.press("Tab");

    const pick = i => ({ lifeStatus: i.lifeStatus, gestationalAge: i.gestationalAge, lmp: i.lmp, karyotype: i.karyotype });
    const want = {
      z: { lifeStatus: "pregnancy", gestationalAge: "20 wk", lmp: "2026-07-01", karyotype: "47,XY,+21" },
      k2: { lifeStatus: undefined, gestationalAge: undefined, lmp: undefined, karyotype: "45,X" },
    };
    const check = async (data, what) => {
      for (const [who, fields] of Object.entries(want)) t.equal(pick(await t.individual(who, data)), fields, `${who}: ${what}`);
    };
    await check(undefined, "the store has what was set on the Person tab");
    const drawn = await t.text(t.person("z"));
    t.match(drawn, /20 wk/, "the gestational age is drawn under the symbol");
    t.match(drawn, /LMP:\s*2026-07-01/, "and the LMP");
    t.match(drawn, /47,XY,\+21/, "and the karyotype");
    t.match(await t.text(t.person("k2")), /45,X/, "a karyotype is drawn under someone born too");

    await t.reload();
    await check(undefined, "after a reload it is all still there");
    await check((await t.stored(id)).data, "and it is what the server holds");
    t.match(await t.text(t.person("z")), /20 wk[^]*47,XY,\+21/, "and drawn again");
  },
};
