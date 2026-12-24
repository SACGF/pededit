// Type in the Person tab's fields, tab away, reload: saved.
export default {
  name: "person-tab-saves",
  about: "Text typed on the Person tab is saved by auto-save and is there after a reload",
  async run(t) {
    const id = await t.openFixture("test-data/pedigrees/structure/cousin-couple.json");
    await t.click('[data-individual-id="k1"]');
    t.match(await t.text('[data-testid="panel-person"]'), /Affected/, "clicking a person opens the Person tab");
    // The tab follows each new selection, and a tab chosen by hand stays until then.
    await t.click('[data-testid="panel-tab-pedigree"]');
    t.equal(await t.count('[data-testid="panel-pedigree"]'), 1, "the Pedigree tab opens with someone selected");
    await t.click('[data-individual-id="k2"]');
    t.equal(await t.count('[data-testid="panel-person"]'), 1, "selecting someone else shows the Person tab again");
    await t.click('[data-testid="panel-tab-pedigree"]');
    await t.click('[data-individual-id="k2"]');
    t.equal(await t.count('[data-testid="panel-person"]'), 1, "and so does clicking the selected person");
    await t.press("Escape");
    t.equal(await t.count('[data-testid="panel-pedigree"]'), 1, "selecting nobody shows the Pedigree tab");
    await t.click('[data-individual-id="k1"]');
    const name = "Élodie O'Brien <Jr> & co";
    const notes = "Line one\nLine two";
    await t.fill('input[aria-label="Name"]', name);
    await t.fill('input[aria-label="Date of birth"]', "1984-02");
    await t.fill('textarea[aria-label="Notes"]', notes);
    await t.press("Tab");
    await t.click('[data-testid="panel-person"] label:has-text("Deceased") input');
    await t.fill('input[aria-label="Date of death"]', "2020");
    await t.press("Tab");
    const want = { name, dob: "1984-02", notes, deceased: true, dod: "2020" };
    const pick = i => ({ name: i.name, dob: i.dob, notes: i.notes, deceased: i.deceased, dod: i.dod });
    t.equal(pick(await t.individual("k1")), want, "the store has what was typed");
    t.match(await t.text('[data-individual-id="k1"]'), /lodie/, "the name is drawn under the symbol");
    t.match(await t.text('[data-individual-id="k1"]'), /b\. 1984/, "with the year of birth, not the full date");

    await t.reload();
    t.equal(pick(await t.individual("k1")), want, "after a reload it is all still there");
    t.equal(pick(await t.individual("k1", (await t.stored(id)).data)), want, "and it is what the server holds");
    await t.click('[data-individual-id="k1"]');
    t.equal(await t.eval(() => document.querySelector('input[aria-label="Name"]').value), name, "the Person tab shows the saved name");
    t.equal(await t.eval(() => document.querySelector('textarea[aria-label="Notes"]').value), notes, "and the notes, line break kept");

    // Dates in the order chosen in Settings (#300), stored year first.
    const dob = 'input[aria-label="Date of birth"]';
    const shown = () => t.eval(() => document.querySelector('input[aria-label="Date of birth"]').value);
    await t.click('button[title*="ettings"]');
    await t.select('select[name="dateOrder"]', "dmy");
    await t.press("Escape");
    await t.click('[data-individual-id="k1"]');
    for (const [typed, stored, back] of [["3/4/1980", "1980-04-03", "03/04/1980"], ["14.03.1981", "1981-03-14", "14/03/1981"], ["1982/03/14", "1982-03-14", "14/03/1982"]]) {
      await t.fill(dob, typed);
      t.equal(await shown(), typed, `${typed} stays as typed while typing`);
      await t.press("Tab");
      t.equal((await t.individual("k1")).dob, stored, `${typed} is stored as ${stored}`);
      t.equal(await shown(), back, `and shown as ${back}`);
    }
    t.match(await t.text('[data-testid="panel-person"]'), /14 March 1982/, "the date read is spelled out");
    // Not a date: an error, said once they leave the field, not on every key.
    const unread = '[data-problem-message="dob-unparseable:k1"]';
    await t.fill(dob, "19");
    t.equal(await t.count(unread), 0, "half a year typed says nothing yet");
    const marked = '[data-individual-id="k1"] [data-problem-marker="error"]';
    t.equal([await t.count('[data-testid="problems-menu"]'), await t.count(marked)], [0, 0], "nor does the toolbar or the chart");
    await t.press("Tab");
    t.equal(await t.count(`[data-problem-severity="error"] ${unread}`), 1, "leaving the field says it is not a date, as an error");
    t.equal([await t.count('[data-testid="problems-menu"]'), await t.count(marked)], [1, 1], "with the toolbar and the chart");
    await t.fill(dob, "fdafdasfd");
    t.equal(await t.count(unread), 1, "a message already there stays while it is still wrong");
    await t.fill(dob, "1980");
    t.equal(await t.count(unread), 0, "and goes as soon as it is right");
    await t.fill(dob, "03/14/1980");
    t.equal(await t.count(unread), 0, "waiting again after that");
    await t.press("Enter");
    t.equal(await t.count(unread), 1, "until Enter or leaving the field");
    await t.press("Tab");
    t.match(await t.text('[data-testid="panel-person"]'), /Not read as a date/, "a month of 14 is an error, never swapped");
    await t.fill(dob, "14/03/1982");
    await t.press("Tab");
    await t.reload();
    await t.click('[data-individual-id="k1"]');
    t.equal(await shown(), "14/03/1982", "the date and the order are kept after a reload");

    // A typed age keeps the day it was typed, and the legend says it.
    const typedAge = async () => ({ age: (await t.individual("k2")).age, on: (await t.individual("k2")).ageEnteredOn });
    await t.click('[data-individual-id="k2"]');
    t.equal(await t.count('[data-testid="age-entered-hint"]'), 0, "with no age typed there is no hint about it");
    await t.fill('input[aria-label="Age"]', "50s");
    await t.press("Tab");
    const day = await t.eval(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-"); });
    t.equal(await typedAge(), { age: "50s", on: day }, "a typed age is stored with the day");
    t.match(await t.text('[data-testid="age-entered-hint"]'), /year or date of birth/, "and the Person tab says what a worked-out age needs");
    await t.click('[data-testid="panel-tab-pedigree"]');
    t.match(await t.text('[data-testid="legend-ages-as-of"]'), new RegExp(`Ages entered on: ${day.split("-").reverse().join("/")}`), "which the legend gives");
    await t.click('[data-individual-id="k2"]');
    await t.fill('input[aria-label="Age"]', "");
    await t.press("Tab");
    t.equal(await typedAge(), {}, "clearing the age clears the day");
    await t.click('[data-individual-id="k1"]');

    // Ages of living people (#301), counted to the date in clinical details.
    t.equal((await t.individual("k1")).deceased, true, "k1 is deceased");
    await t.click('[data-testid="panel-person"] label:has-text("Deceased") input');
    await t.click('button[title="Pedigree settings"]');
    await t.click('input[name="showLivingAges"]');
    await t.press("Escape");
    const today = new Date();
    const age = today.getFullYear() - 1982 - (today.getMonth() < 2 || (today.getMonth() === 2 && today.getDate() < 14) ? 1 : 0);
    t.match(await t.text('[data-individual-id="k1"]'), new RegExp(`${age}y`), "a living person's age is drawn, counted to today");
    await t.click('[data-individual-id="k1"]');
    await t.fill(dob, "1960");
    await t.press("Tab");
    const lastDay = today.getMonth() === 11 && today.getDate() === 31;
    t.match(await t.text('[data-individual-id="k1"]'), new RegExp(`${lastDay ? "" : "~"}${today.getFullYear() - 1960}y`), "from a year alone it is approximate");
    await t.click('[data-testid="panel-tab-pedigree"]');
    if (!lastDay) t.match(await t.text('[data-testid="legend-ages-as-of"]'), /~: approximate age/, "and the legend explains the ~");
    await t.click('[data-individual-id="k1"]');
    await t.fill(dob, "14/03/1982");
    await t.press("Tab");
    await t.click('[data-testid="panel-tab-pedigree"]');
    await t.click('[data-testid="clinical-details"] button');
    await t.fill('[data-testid="clinical-details"] input[aria-label="Date"]', "13/3/2020");
    await t.press("Tab");
    t.match(await t.text('[data-individual-id="k1"]'), /37y/, "and to the date recorded once there is one");
    t.match(await t.text('[data-testid="legend-ages-as-of"]'), /Ages as of: 13\/03\/2020/, "the legend says which day");
    t.match(await t.text('[data-testid="legend-clinical-details"]'), /Date: 13\/03\/2020/, "in the same order as the date recorded");
    // One setting for every date, at once.
    await t.click('button[title="Pedigree settings"]');
    await t.select('select[name="dateOrder"]', "mdy");
    await t.press("Escape");
    t.match(await t.text('[data-testid="legend-ages-as-of"]'), /03\/13\/2020/, "month first in Settings: the legend changes");
    t.match(await t.text('[data-testid="legend-clinical-details"]'), /03\/13\/2020/, "with the date recorded");
    t.equal(await t.eval(() => document.querySelector('[data-testid="clinical-details"] input[aria-label="Date"]').value), "03/13/2020", "and its field");
    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.waitFor('[data-testid="image-link-href"][href*="dateOrder=mdy"]');
    const link = await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href);
    t.match(await (await t.page.request.get(link)).text(), /03\/13\/2020/, "and the figure the server draws for the image link");
    await t.click('[role="dialog"] button:has-text("Cancel")');
    await t.reload();
    t.match(await t.text('[data-individual-id="k1"]'), /37y/, "the setting is saved with the pedigree");
  },
};
