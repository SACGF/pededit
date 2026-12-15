// Published images (#280): signed in, the export dialog publishes the
// figure at a short link, as PNG or SVG, redraws it at the same link and
// unpublishes it. Needs Django (`servers.mjs up`).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export default {
  name: "published-image",
  asAgent: true,
  about: "Signed in, on a pedigree of your own Publish waits for de-identification or the family's consent; the export dialog's Publish image puts a de-identified PNG at a short link anyone can open and search engines do not list; Publish as SVG redraws it as SVG at the same link, the dialog shows it again when reopened, and Unpublish takes the link away; in the U shape it publishes a PNG of the U-shape figure; on an example not yet edited, Publish saves your copy and publishes its PNG",
  async run(t) {
    await t.open("/");
    const token = await t.eval(() => localStorage.getItem("access_token"));
    const api = (path, init = {}) => t.api(path, { ...init, token });
    const data = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../../test-data/pedigrees/drawn/collapsed.json"), "utf8"));
    const pedigree = data.pedigree ?? data;
    const created = await (await api("/api/pedigrees/", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Published image flow", data: pedigree }),
    })).json();
    const names = pedigree.individuals.map(i => i.name).filter(n => n && n.length > 2);
    try {
      await t.open(`/p/${created.id}`);
      await t.waitFor('button[title="Add male"]');
      await t.click('button[title="Export as SVG, PNG or PDF"]');
      await t.waitFor('[data-testid="image-consent"]');
      await t.waitFor('[data-testid="image-link-href"]');
      t.match(await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href), /render-svg\/\?data=/, "not yet published, an SVG has its data link and a Publish button");

      await t.click('[role="dialog"] input[value="png"]');
      await t.click('[role="dialog"] input[name="pngDpi"][value="150"]');
      const publishDisabled = () => t.eval(() => document.querySelector('[data-testid="image-publish"]').disabled);
      t.equal(await publishDisabled(), true, "with names in it, Publish waits for the family's consent");
      await t.click('[data-testid="image-consent"]');
      t.equal(await publishDisabled(), false, "ticked, it can be published");
      await t.click('[data-testid="image-consent"]');
      await t.click('[role="dialog"] label:has-text("De-identify (replace")');
      t.equal(await t.eval(() => !!document.querySelector('[data-testid="image-consent"]')), false, "de-identified, no consent is asked");
      t.equal(await publishDisabled(), false, "and it can be published");
      await t.click('[data-testid="image-publish"]');
      await t.waitFor('[data-testid="image-published"]');
      t.match(await t.text('[data-testid="image-published"]'), /Published as PNG at 150 dpi/, "published as a PNG at 150 dpi");
      const pngUrl = await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href);
      t.match(pngUrl, /\/api\/images\/[A-Za-z0-9_-]{22}\.png$/, "at a short link");
      const png = await t.page.request.get(pngUrl, { headers: {} });
      t.equal([png.status(), png.headers()["content-type"]], [200, "image/png"], "which anyone can open");
      t.equal(png.headers()["x-robots-tag"], "noindex", "but search engines do not list");
      t.equal([...(await png.body()).subarray(1, 4)].map(c => String.fromCharCode(c)).join(""), "PNG", "and is a PNG");

      await t.click('[role="dialog"] input[value="svg"]');
      await t.click('[role="dialog"] button:has-text("Publish as SVG")');
      await t.waitFor('[data-testid="image-published"]:has-text("Published as SVG")');
      const svgUrl = await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href);
      t.equal(svgUrl, pngUrl.replace(/\.png$/, ".svg"), "Publish as SVG redraws it as SVG at the same link");
      const svg = await (await t.page.request.get(svgUrl)).text();
      t.match(svg, /Hosted on /, "with the credit line");
      const labels = new Set([...svg.matchAll(/>([^<>]+)</g)].map(m => m[1].trim()));
      t.equal(names.filter(n => labels.has(n)), [], "de-identified: no names in it");
      t.equal((await t.page.request.get(pngUrl)).status(), 404, "the PNG link is gone");

      await t.click('[role="dialog"] button:has-text("Cancel")');
      await t.click('button[title="Export as SVG, PNG or PDF"]');
      await t.waitFor('[data-testid="image-published"]');
      t.equal(await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href), svgUrl, "reopened, the dialog shows the published link");

      await t.click('[role="dialog"] button:has-text("Update image")');
      await t.waitFor('[data-testid="image-published"]');
      t.equal(await t.eval(() => document.querySelector('[data-testid="image-link-href"]').href), svgUrl, "Update image redraws it at the same link");

      await t.click('[role="dialog"] button:has-text("Unpublish")');
      await t.waitFor('[data-testid="image-publish"]');
      t.equal((await t.page.request.get(svgUrl)).status(), 404, "Unpublish takes the link away");

      await t.click('[role="dialog"] input[value="png"]');
      await t.click('[role="dialog"] label:has-text("Render in U shape")');
      await t.click('[data-testid="image-publish"]');
      await t.waitFor('[data-testid="image-published"]');
      const info = await (await api(`/api/pedigrees/${created.id}/image/`)).json();
      t.equal([info.format, info.options.uShape], ["png", true], "in the U shape, Publish PNG publishes the U-shape figure");
      const uPng = await t.page.request.get(info.url);
      t.equal([uPng.status(), uPng.headers()["content-type"]], [200, "image/png"], "which anyone can open");
      await t.click('[role="dialog"] button:has-text("Unpublish")');
      await t.waitFor('[data-testid="image-publish"]');
      await t.click('[role="dialog"] button:has-text("Cancel")');
    } finally {
      await api(`/api/pedigrees/${created.id}/`, { method: "DELETE" });
    }

    // An example with no copy yet is published too: Publish saves the copy first.
    await t.open("/example/simple-family");
    await t.waitFor('button[title="Add male"]');
    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.click('[role="dialog"] input[value="png"]');
    await t.click('[role="dialog"] label:has-text("De-identify (replace")');
    await t.waitFor('[data-testid="image-publish"]');
    await t.click('[data-testid="image-publish"]');
    await t.waitFor('[data-testid="image-published"]');
    const copyId = await t.currentId();
    t.ok(copyId, "on an example, Publish saves your copy");
    try {
      const exInfo = await (await api(`/api/pedigrees/${copyId}/image/`)).json();
      t.equal(exInfo.format, "png", "and publishes its PNG");
      t.equal((await t.page.request.get(exInfo.url)).status(), 200, "which anyone can open");
      await t.click('[role="dialog"] button:has-text("Unpublish")');
      await t.waitFor('[data-testid="image-publish"]');
      await t.click('[role="dialog"] button:has-text("Cancel")');
    } finally {
      await api(`/api/pedigrees/${copyId}/`, { method: "DELETE" });
    }
  },
};
