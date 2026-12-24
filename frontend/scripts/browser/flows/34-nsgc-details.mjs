// NSGC details with fields of their own (#112), set on the Person tab, drawn
// under the symbol, saved and reloaded.
const PERSON = '[data-testid="panel-person"]';

/**
 * Open the Person tab's folded fields when they are folded: the body's
 * (pregnancy, twin, karyotype...) and the family's (adoption, donor...).
 */
async function openDetails(t) {
  for (const id of ["more-details-body", "more-details-family"]) {
    if (await t.count(`[data-testid="${id}"]`)) await t.click(`[data-testid="${id}"]`);
  }
}

export default {
  name: "nsgc-details",
  about: "Person tab: a pregnancy's gestational age, LMP and how its sex was found, anyone's karyotype and VSC, a group symbol's number or n, a twin set's proven zygosity (also from both twins' menu and Person tab and one twin's menu, #279) and adoption by a relative are drawn, saved and there after a reload (#112)",
  async run(t) {
    const id = await t.openFixture("test-data/pedigrees/structure/cousin-couple.json");

    // A pregnancy: gestational age, LMP and karyotype under the P.
    await t.click(t.person("z"));
    await openDetails(t);
    await t.select(`${PERSON} select[aria-label="Pregnancy / loss"]`, "pregnancy");
    await t.fill(`${PERSON} input[aria-label="Gestational age"]`, "20 wk");
    await t.fill(`${PERSON} input[aria-label="Last menstrual period"]`, "2026-07-01");
    await t.select(`${PERSON} select[aria-label="Sex found by"]`, "ultrasound");
    await t.fill(`${PERSON} input[aria-label="Karyotype"]`, "47,XY,+21");
    await t.press("Tab");
    // A karyotype under someone born.
    await t.click(t.person("k2"));
    await openDetails(t);
    await t.fill(`${PERSON} input[aria-label="Karyotype"]`, "45,X");
    await t.press("Tab");
    // And a variation in sex characteristics (NSGC 2022, #277).
    await t.click(`${PERSON} label:has-text("Variation in sex characteristics") input`);
    // s1 and s2 as dizygotic twins whose zygosity is proven.
    await t.click(t.person("s1"));
    await openDetails(t);
    await t.select(`${PERSON} select[aria-label="Zygosity"]`, "dizygotic");
    await t.click(`${PERSON} input[aria-label="Zygosity proven"]`);
    // k1 adopted by a relative: adopted out, his aunt s2 as a social parent.
    await t.click(t.person("k1"));
    await openDetails(t);
    await t.select(`${PERSON} select[aria-label="Adoption"]`, "out");
    // Adopted out opens "Adopted by" under Adoption, with no link to click.
    t.equal(await t.count(`${PERSON} label:has-text("Adopted by")`), 1, "adopted out: the social parents field is there, named Adopted by");
    await t.select(`${PERSON} select[aria-label="Add social parent"]`, "s2");
    const adoption = i => ({ adopted: i.adopted, socialParents: i.socialParents });
    const wantAdoption = { adopted: "out", socialParents: ["s2"] };
    const twins = p => p.partnerships.find(x => x.id === "p0")?.twins;
    const wantTwins = [{ members: ["s1", "s2"], zygosity: "dizygotic", proven: true }];

    const pick = i => ({ lifeStatus: i.lifeStatus, gestationalAge: i.gestationalAge, lmp: i.lmp, fetalSexBy: i.fetalSexBy, karyotype: i.karyotype, vsc: i.vsc });
    const want = {
      z: { lifeStatus: "pregnancy", gestationalAge: "20 wk", lmp: "2026-07-01", fetalSexBy: "ultrasound", karyotype: "47,XY,+21", vsc: undefined },
      k2: { lifeStatus: undefined, gestationalAge: undefined, lmp: undefined, fetalSexBy: undefined, karyotype: "45,X", vsc: true },
    };
    const check = async (data, what) => {
      for (const [who, fields] of Object.entries(want)) t.equal(pick(await t.individual(who, data)), fields, `${who}: ${what}`);
    };
    await check(undefined, "the store has what was set on the Person tab");
    t.equal(twins(await t.pedigree()), wantTwins, "s1 and s2 are twins with proven zygosity");
    t.equal(await t.count("[data-twin-proven]"), 1, "an asterisk is drawn by their fork");
    t.equal(adoption(await t.individual("k1")), wantAdoption, "k1 is adopted out, with his aunt as a social parent");
    t.equal(await t.count('[data-assisted="social"]'), 1, "a dashed line is drawn from the aunt who adopted him");
    const drawn = await t.text(t.person("z"));
    t.match(drawn, /20 wk/, "the gestational age is drawn under the symbol");
    t.match(drawn, /female by US/, "and how its sex was found");
    t.match(drawn, /LMP:\s*(2026-07-01|01\/07\/2026|07\/01\/2026)/, "and the LMP");
    t.match(drawn, /47,XY,\+21/, "and the karyotype");
    t.match(await t.text(t.person("k2")), /VSC[^]*45,X/, "VSC and a karyotype are drawn under someone born");

    await t.reload();
    await check(undefined, "after a reload it is all still there");
    const stored = (await t.stored(id)).data;
    await check(stored, "and it is what the server holds");
    t.equal(twins(await t.pedigree()), wantTwins, "the twins are still proven after a reload");
    t.equal(twins(stored), wantTwins, "and on the server");
    t.equal(await t.count("[data-twin-proven]"), 1, "and the asterisk is drawn again");
    t.equal(adoption(await t.individual("k1", stored)), wantAdoption, "the adoption by a relative is on the server");
    t.equal(await t.count('[data-assisted="social"]'), 1, "and its dashed line is drawn again");
    t.match(await t.text(t.person("z")), /20 wk[^]*female by US[^]*47,XY,\+21/, "and drawn again");
    t.match(await t.text(t.person("k2")), /VSC/, "VSC is drawn again");

    // Proven zygosity from wherever the set is selected (#279): both twins'
    // menu, the Person tab for the two, and one twin's own menu.
    const proven = async () => twins(await t.pedigree())?.[0]?.proven ?? false;
    const menuItem = async (on, text) => {
      await t.rightClick(t.person(on));
      await t.click(`[data-context-menu] button:text-is("${text}")`);
      await t.sleep(200);
    };
    await t.click(t.person("s1"));
    await t.holding("Shift", () => t.click(t.person("s2")));
    await menuItem("s1", "Zygosity proven");
    t.equal(await proven(), false, "both twins selected: their menu's Zygosity proven unticks it");
    await t.click(`${PERSON} [data-testid="selection-twins-form"] input[aria-label="Zygosity proven"]`);
    t.equal(await proven(), true, "and the Person tab for the two ticks it again");
    await t.press("Escape");
    await t.click(t.person("s2"));
    await menuItem("s2", "Zygosity proven");
    t.equal(await proven(), false, "one twin's own menu unticks it");
    await menuItem("s2", "Zygosity proven");
    t.equal(await proven(), true, "and ticks it");
    t.equal(twins((await t.stored(id)).data), wantTwins, "the server holds the set as proven");

    // A group symbol (#277): k1 stands for several brothers. Typed on the Person tab; "1" is not a group.
    await t.click(t.person("k1"));
    await openDetails(t);
    const size = `${PERSON} input[aria-label="Group size"]`;
    await t.fill(size, "1");
    t.equal((await t.individual("k1")).groupSize, undefined, "a group of 1 is not saved");
    t.match(await t.text(PERSON), /A number of 2 or more, or n/, "and the field says what it takes");
    await t.fill(size, "n");
    t.equal((await t.individual("k1")).groupSize, "n", "n: a group whose number is not known");
    t.equal(await t.count(`${t.person("k1")} [data-branch-count="n"]`), 1, "n is drawn inside the symbol");
    // k1 has a partner and a child, which a group cannot have. Said once the field is left.
    await t.press("Tab");
    t.equal(await t.count('[data-problem-message^="group-with-family"]'), 1, "a group with a partner is flagged on the Person tab");
    await t.fill(size, "4");
    await t.press("Tab");
    t.equal((await t.individual("k1")).groupSize, 4, "a number replaces it");
    t.equal(await t.count(`${t.person("k1")} [data-branch-count="4"]`), 1, "and is drawn inside the symbol");
    await t.reload();
    t.equal((await t.individual("k1", (await t.stored(id)).data)).groupSize, 4, "the group is what the server holds");
    t.equal(await t.count(`${t.person("k1")} [data-branch-count="4"]`), 1, "and drawn again after a reload");
    await t.click(t.person("k1"));
    await openDetails(t);
    await t.fill(size, "");
    t.equal((await t.individual("k1")).groupSize, undefined, "cleared, k1 is one person again");
    t.equal(await t.count(`${t.person("k1")} [data-branch-count]`), 0, "with no number inside");
  },
};
