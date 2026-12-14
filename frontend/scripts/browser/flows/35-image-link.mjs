// The export dialog's image link (#38): a link to the figure the dialog
// shows, drawn by the server. De-identified, the link carries no name.
// Needs Django for the render API (`servers.mjs up`).
const texts = svg => [...svg.matchAll(/>([^<>]+)</g)].map(m => m[1].trim()).filter(Boolean);

export default {
  name: "image-link",
  about: "The export dialog's Image link opens in a new tab and is the figure the dialog downloads, with the credit line; de-identified it is the de-identified figure and the link has no name in it; a PNG is only published, signed in, and a PDF has none; in the U shape it is the U-shape figure, with or without the married-in partners",
  async run(t) {
    await t.openFixture("fixture:collapsed");
    const names = (await t.pedigree()).individuals.map(i => i.name).filter(n => n && n.length > 2);
    t.ok(names.length > 0, "the pedigree has names");
    const fetchSvg = async href => {
      const resp = await t.page.request.get(href);
      return { status: resp.status(), type: resp.headers()["content-type"], svg: await resp.text() };
    };
    const linkAndDownload = async () => {
      const href = await t.eval(() => document.querySelector('[data-testid="image-link-href"]')?.getAttribute("href"));
      const downloaded = (await import("node:fs")).readFileSync(await t.download('[role="dialog"] button:has-text("Download")'), "utf8");
      return { href, downloaded };
    };

    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.waitFor('[data-testid="image-link-href"]');
    t.equal(await t.eval(() => document.querySelector('[data-testid="image-link-href"]').target), "_blank", "the link opens in a new tab");
    t.match(await t.text('[data-testid="image-link"]'), /Sign in to publish the SVG at a short link/, "signed out, it says what signing in adds");
    await t.click('[role="dialog"] input[value="png"]');
    t.match(await t.text('[data-testid="image-link"]'), /A PNG link needs PedEdit to keep the image\. Sign in to publish the PNG/, "a PNG has no link signed out, only publishing once signed in");
    t.equal(await t.count('[data-testid="image-link-href"]'), 0, "and no link is shown for it");
    await t.click('[role="dialog"] input[value="pdf"]');
    t.equal(await t.count('[data-testid="image-link"]'), 0, "a PDF has no image link");
    await t.click('[role="dialog"] input[value="svg"]');
    await t.waitFor('[data-testid="image-link-href"]');
    let { href, downloaded } = await linkAndDownload();
    t.match(href, /\/api\/pedigrees\/render-svg\/\?data=/, "it is a render-svg link");
    let got = await fetchSvg(href);
    t.equal([got.status, got.type], [200, "image/svg+xml; charset=utf-8"], "the server draws it");
    t.equal(texts(got.svg), [...texts(downloaded), `Hosted on ${new URL(href).hostname}`], "with the downloaded figure's text, and the credit line");

    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.click('[role="dialog"] label:has-text("De-identify")');
    await t.waitFor('[data-testid="image-link-href"][href*="deidentified=true"]');
    ({ href, downloaded } = await linkAndDownload());
    got = await fetchSvg(href);
    t.equal(texts(got.svg), [...texts(downloaded), `Hosted on ${new URL(href).hostname}`], "de-identified, the link draws the de-identified figure");
    const carried = await t.eval(async data => {
      const { decodeShareFragment } = await import("/src/io/share/encode.ts");
      const d = await decodeShareFragment(`data=${data}`);
      return JSON.stringify(d.ok ? d.pedigree : null);
    }, new URL(href).searchParams.get("data"));
    t.ok(carried !== "null", "the link's pedigree reads back");
    t.equal(names.filter(n => carried.includes(n)), [], "and has none of the names in it");

    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.click('[role="dialog"] label:has-text("Render in U shape")');
    await t.waitFor('[data-testid="image-link-href"][href*="uShape=true"]');
    ({ href, downloaded } = await linkAndDownload());
    t.ok(!href.includes("uShapePartners"), "the U shape's link leaves the partners at their default");
    got = await fetchSvg(href);
    t.equal(texts(got.svg), [...texts(downloaded), `Hosted on ${new URL(href).hostname}`], "in the U shape, the link draws the U-shape figure");

    await t.click('button[title="Export as SVG, PNG or PDF"]');
    await t.click('[role="dialog"] label:has-text("Include married-in partners")');
    await t.waitFor('[data-testid="image-link-href"][href*="uShapePartners=false"]');
    ({ href, downloaded } = await linkAndDownload());
    got = await fetchSvg(href);
    t.equal(texts(got.svg), [...texts(downloaded), `Hosted on ${new URL(href).hostname}`], "and without the married-in partners, the figure without them");
  },
};
