import type { ReactNode } from "react";
import { AppLink, H2, P } from "./GuideLayout";

/**
 * The read-only link's data of the worked example in
 * docs/pedigree-json-format.md ("The `data` parameter"), a made-up family.
 * The guide's test checks the docs still have it.
 */
export const EXAMPLE_DATA =
  "H4sIAAAAAAAAA5VSTWsbMRD9K-adZZDWDrQ69yuBkEByKz7Iq1l76O5ISLKxa_a_F7m2N4HS0otgxPDevI8TupAGV2ARyZPnMo_keZOIoLCnlDkIrFEoXHqCxeeDG2JPs84N3B-hcNu3J7B43rPfuT7Dfj-BPSzYQCHTARaD6yuu6zpqC3nYzvWZFDKvn5KnBKsVxA2V6CFsBaO6gjQ3kI7-B-bRpXqlD2tYmI93zVwv5mb5BnnxN-SSdqQQU1g7uY3veLYxvFIaqmB8e7Zaa9PcaawmguU_9XtqyWX6A4FRkFAow-ITk5-xzFg6J-0R40ohulSEUt5yfON4rI5PWZhrCNNX89vSCwRJeepqftFUFWdHeFkl1Et6ls3lmhOG4KurLJlSqd2Y1HzhlMtF0qgQWYT8c8hc9_K5Hov6HmDNB61whG2WehwVWid7l1-oFJbNeVOCp_wY9uTWtXXXfMXF1_A18WSUuFjnF_5JsI0eFXbSh_YH-ft3Xazcq3H8BTWJQwrwAgAA";

const SITE = "https://pededit.com";
const IMAGE = `${SITE}/api/pedigrees/render-svg/?data=${EXAMPLE_DATA}`;

const POST_SNIPPET = `<div id="pedigree"></div>
<script>
  const pedigree = { /* a downloaded PedEdit file */ };
  fetch("${SITE}/api/pedigrees/render-svg/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(pedigree),
  })
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((svg) => {
      const img = new Image();
      img.src = URL.createObjectURL(svg);
      document.getElementById("pedigree").append(img);
    });
</script>`;

function Code({ children }: { children: ReactNode }) {
  return <pre className="mb-4 bg-gray-50 border border-gray-200 p-3 text-xs leading-snug overflow-x-auto whitespace-pre-wrap break-all">{children}</pre>;
}

function C({ children }: { children: ReactNode }) {
  return <code className="text-sm bg-gray-50 px-1">{children}</code>;
}

/** Long links shown cut short, so the page stays readable; the link itself is whole. */
function LongLink({ href }: { href: string }) {
  const cut = href.indexOf("data=") + "data=".length + 24;
  return <a href={href} className="text-black underline underline-offset-2 break-all">{href.slice(0, cut)}…</a>;
}

export function WebPageGuide() {
  return (
    <>
      <P>
        PedEdit can draw a pedigree as an image at a link, so it can go into a web page, a wiki, a README or a
        slide without downloading and uploading a file. There are two ways: a link with the pedigree in it, which
        works anywhere an image link does, and a few lines of JavaScript for a web page, which keeps the pedigree
        out of the link.
      </P>
      <P>
        Either way the pedigree can be read by anyone who sees the page. Leave names, dates and anything else
        identifying out, or de-identify it as described below.
      </P>

      <H2 id="image-link">An image link</H2>
      <P>
        In the editor, click <strong>Export</strong>, then <strong>SVG, PNG or PDF</strong>, with SVG picked. Under the options
        is <strong>SVG image link</strong>: a link to the figure the dialog shows, de-identified, compact or with the
        key in another corner if you chose those. Click it to open the image in a new tab, or click{" "}
        <strong>Copy</strong>. It looks like this:
      </P>
      <Code><LongLink href={IMAGE} /></Code>
      <P>That link, shown as an image (a made-up family):</P>
      <figure className="my-6 flex justify-center">
        <img
          src={`/api/pedigrees/render-svg/?data=${EXAMPLE_DATA}`}
          alt="An example family drawn by PedEdit from an image link: two parents, a son who died in infancy and an affected daughter, the proband"
          className="max-w-full border border-gray-200"
          loading="lazy"
        />
      </figure>
      <P>Put it where an image goes. In Markdown (GitHub, many wikis):</P>
      <Code>![Pedigree]({IMAGE.slice(0, IMAGE.indexOf("data=") + 29)}…)</Code>
      <P>In HTML:</P>
      <Code>&lt;img src=&quot;{IMAGE.slice(0, IMAGE.indexOf("data=") + 29)}…&quot; alt=&quot;Pedigree&quot;&gt;</Code>
      <P>
        The image has a small &ldquo;Hosted on pededit.com&rdquo; line under it. The link is the pedigree itself,
        so it keeps drawing the pedigree as it was: after a change, copy a new link from the Export dialog.
      </P>
      <P>
        Tick <strong>De-identify</strong> in the dialog first for a public page: the link then carries only the
        de-identified pedigree, with people labelled by generation (I-1, II-3) and no names or dates. Without it,
        everything in the pedigree is in the link. The link is sent to the server each time the image is shown, so
        what is in it is kept in the server&apos;s request logs for 14 days (see <AppLink to="/your-data">What happens to your pedigrees</AppLink>), and in
        those of anything between. A family of five makes a link of about 0.4 KB and one of a hundred about 4.5 KB;
        pededit.com takes links up to about 8 KB, and the dialog says when a pedigree is too large for one.
      </P>

      <H2 id="publish">Publishing an image (signed in)</H2>
      <P>
        Signed in, on a pedigree saved to your account or to no account, the same place in the dialog has <strong>Publish SVG</strong>, or{" "}
        <strong>Publish PNG</strong> with PNG picked. A PNG has no link without it. PedEdit keeps the figure at a short link, such as{" "}
        <C>https://pededit.com/api/images/…png</C>, as an SVG or as a PNG at the resolution chosen, so it shows in
        email, Word, Google Docs and chat as well as web pages. The pedigree is not in the link and is not kept,
        only the figure.
      </P>
      <P>
        Anyone with the link can see the image, so publish it de-identified. A figure with names in it is published
        only once you tick that the family agreed to it being public. Search engines are asked not to list the image,
        but a page that shows it can still be found.
      </P>
      <P>
        You have one published image of each pedigree; someone else who publishes it has their own, at another
        link. <strong>Update image</strong> redraws yours from the pedigree as it is now, at the same link, so a page that
        shows it shows the new version within a few minutes. <strong>Unpublish</strong> takes it away, as deleting
        the pedigree or your account does.
      </P>

      <H2 id="web-page">In a web page, without the pedigree in a link</H2>
      <P>
        A web page can send the pedigree to PedEdit and show the image it gets back. Download the pedigree from the
        editor (Export, JSON) and paste the file&apos;s text in for <C>{"{ /* a downloaded PedEdit file */ }"}</C>:
      </P>
      <Code>{POST_SNIPPET}</Code>
      <P>
        This works from a page on any site. The pedigree is still in the page for anyone who views its source, and
        it is drawn again on every visit, so for a page many people see, download the image from the editor
        (Export, SVG, PNG or PDF) and put it on the page as a plain image instead. It needs JavaScript, so it does not work in
        Markdown, most wikis or email: use the image link there.
      </P>
      <P>
        The full details, including PED files, error answers and the limits, are in the{" "}
        <a href="/docs/pedigree-json-format.md" className="text-black underline underline-offset-2">PedEdit JSON format</a>{" "}
        reference, under &ldquo;Drawing a pedigree and importing PED through the API&rdquo;.
      </P>

      <H2 id="saved-link">Why not the pedigree&apos;s own link</H2>
      <P>
        A saved pedigree is at <C>/p/</C> and a long id, and anyone with that id can open and change it, signed in
        or not. Its image is at <C>/api/pedigrees/</C>, the id, then <C>/svg/</C>, but that puts the id in the
        page: use it only where everyone who can see the page may also edit the pedigree. Use the image link above
        everywhere else.
      </P>
    </>
  );
}
