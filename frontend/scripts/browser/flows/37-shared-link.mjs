// A pedigree's link opens for anyone who has it, owned or not, and the
// owner only lists it (#285). Signed in as the agent: a pedigree saved to
// no account publishes a PNG and is added to Your pedigrees; one saved to
// another account (the throwaway agent's) opens and edits by its link, but
// cannot be deleted, removed from the server or published, and Make a copy
// gives the user one of their own. Needs Django
// (`servers.mjs up`).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mintAgentTokens } from "../harness.mjs";

export default {
  name: "shared-link",
  asAgent: true,
  about: "Signed in, a pedigree saved to no account publishes a PNG of its own and is added to Your pedigrees, keeping its link for everyone; one saved to another account opens and edits by its link but cannot be deleted, removed from the server or published; Make a copy saves the user's own at a new link, which they can publish, and Back returns to the original",
  async run(t) {
    await t.open("/");
    const token = await t.eval(() => localStorage.getItem("access_token"));
    const other = mintAgentTokens({ throwaway: true }).access;
    const data = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../../test-data/pedigrees/drawn/collapsed.json"), "utf8"));
    const pedigree = data.pedigree ?? data;
    const post = async (title, signedIn) => (await t.api("/api/pedigrees/", { method: "POST", json: { title, data: pedigree }, token: signedIn })).json();
    const anon = await post("Made signed out");
    const theirs = await post("Saved to another account", other);
    let copy = null;
    try {
      // Made signed out, opened signed in: the user's report on pededit.com.
      await t.open(`/p/${anon.id}`);
      await t.waitFor('[data-testid="where-kept-account"]');
      t.match(await t.text('[data-testid="where-kept-account"]'), /Not saved to an account/, "the Pedigree tab says it is saved to no account");
      await t.click('button[title="Export as SVG, PNG or PDF"]');
      await t.click('[role="dialog"] input[value="png"]');
      await t.click('[role="dialog"] label:has-text("De-identify (replace")');
      await t.waitFor('[data-testid="image-publish"]');
      t.equal(await t.count('[data-testid="image-link-png"]'), 0, "the export dialog offers Publish PNG, not a reason it cannot");
      await t.click('[data-testid="image-publish"]');
      await t.waitFor('[data-testid="image-published"]');
      const png = await t.page.request.get(await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href));
      t.equal([png.status(), png.headers()["content-type"]], [200, "image/png"], "and publishes it at a short link");
      await t.click('[role="dialog"] button:has-text("Unpublish")');
      await t.waitFor('[data-testid="image-publish"]');
      await t.click('[role="dialog"] button:has-text("Cancel")');

      await t.click('[data-testid="add-to-account"]');
      await t.waitFor('[data-testid="where-kept-account"]:has-text("Saved to your account")');
      const mine = (await (await t.api("/api/pedigrees/", { token })).json()).map(p => p.id);
      t.ok(mine.includes(anon.id), "Add to your pedigrees lists it under Your pedigrees");
      t.equal(await t.count('[data-testid="add-to-account"]'), 0, "and the button goes");
      await t.status(await t.api(`/api/pedigrees/${anon.id}/`), 200, "its link still opens signed out");

      // Saved to another account: open and edit by its link, nothing more.
      await t.open(`/p/${theirs.id}`);
      await t.waitFor('[data-testid="where-kept-account"]');
      t.match(await t.text('[data-testid="where-kept-account"]'), /Saved to another account/, "another account's pedigree opens by its link");
      t.equal(await t.count('[data-testid="where-kept"] button:has-text("Remove from the server")'), 0, "with no Remove from the server");
      t.equal(await t.count('[data-testid="add-to-account"]'), 0, "and no Add to your pedigrees");
      await t.click('button[title="Add male"]');
      const stored = async () => (await (await t.api(`/api/pedigrees/${theirs.id}/`, { token: other })).json()).data.individuals.length;
      for (let i = 0; i < 20 && (await stored()) === pedigree.individuals.length; i++) await t.sleep(250);
      t.equal(await stored(), pedigree.individuals.length + 1, "an edit is saved to it");
      await t.click('button[title="Pedigree settings"]');
      await t.waitFor('[data-testid="delete-not-yours"]');
      t.equal(await t.count('button:has-text("Delete this pedigree")'), 0, "Settings has no Delete, only who can");
      await t.press("Escape");
      await t.click('button[title="Export as SVG, PNG or PDF"]');
      await t.click('[role="dialog"] input[value="png"]');
      await t.waitFor('[data-testid="image-link-png"]');
      t.match(await t.text('[data-testid="image-link-png"]'), /Only the account this pedigree is saved to can publish it/, "and the export dialog says only its account can publish it");
      await t.click('[role="dialog"] button:has-text("Cancel")');

      // Make a copy: the user's own, at a new link, which they can publish.
      await t.click('[data-testid="make-copy"]');
      await t.waitFor('[data-testid="where-kept-account"]:has-text("Saved to your account")');
      copy = new URL(t.page.url()).pathname.split("/").pop();
      t.ok(copy !== theirs.id, "Make a copy opens the copy at a new link");
      const listed = (await (await t.api("/api/pedigrees/", { token })).json()).filter(p => p.id === copy).map(p => p.title);
      t.equal(listed, ["Saved to another account"], "saved to the user's account under the same name");
      t.equal((await (await t.api(`/api/pedigrees/${copy}/`, { token })).json()).data.individuals.length, pedigree.individuals.length + 1, "with the edits made before copying");
      await t.click('button[title="Add male"]');
      const copyCount = async () => (await (await t.api(`/api/pedigrees/${copy}/`, { token })).json()).data.individuals.length;
      for (let i = 0; i < 20 && (await copyCount()) === pedigree.individuals.length + 1; i++) await t.sleep(250);
      t.equal([await copyCount(), await stored()], [pedigree.individuals.length + 2, pedigree.individuals.length + 1], "an edit to the copy leaves the original as it was");
      await t.click('button[title="Export as SVG, PNG or PDF"]');
      await t.click('[role="dialog"] input[value="png"]');
      await t.waitFor('[data-testid="image-consent"]');
      t.equal([await t.count('[data-testid="image-publish"]'), await t.count('[data-testid="image-link-png"]')], [1, 0], "the copy's export dialog offers Publish PNG");
      await t.click('[role="dialog"] button:has-text("Cancel")');
      await t.page.goBack();
      await t.waitFor('[data-testid="where-kept-account"]:has-text("Saved to another account")');
      t.equal(new URL(t.page.url()).pathname, `/p/${theirs.id}`, "Back returns to the original");
    } finally {
      if (copy) await t.api(`/api/pedigrees/${copy}/`, { method: "DELETE", token });
      await t.api(`/api/pedigrees/${anon.id}/`, { method: "DELETE", token });
      await t.api(`/api/pedigrees/${theirs.id}/`, { method: "DELETE", token: other });
    }
  },
};
