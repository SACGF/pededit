import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Pedigree } from "@pedigree-editor/layout-engine";
import { decodeShareFragment, encodeShareFragment } from "../encode";

/*
 * The render API's `data` parameter (#38) is a read-only link's data, and
 * docs/pedigree-json-format.md shows how to make it. Its example must be
 * what this encoder writes for the worked example's family, and its
 * JavaScript recipe must write what the decoder reads. The backend tests
 * draw the same example through the API.
 */

const DOC = readFileSync(resolve(__dirname, "../../../../../docs/pedigree-json-format.md"), "utf-8");

/** The pedigree of the worked example's file. */
function workedExample(): Pedigree {
  const section = DOC.slice(DOC.indexOf("## Worked example"));
  const start = section.indexOf("```json") + "```json".length;
  return JSON.parse(section.slice(start, section.indexOf("```", start))).pedigree as Pedigree;
}

const docData = () => DOC.match(/render-svg\/\?data=([A-Za-z0-9_-]+)/)![1]!;

/** base64url to bytes, with the gzip header's OS byte cleared: zlib sets it per platform. */
function gzipBytes(data: string): number[] {
  const bytes = [...Buffer.from(data, "base64url")];
  bytes[9] = 0;
  return bytes;
}

describe("the render API's data parameter in the docs (#38)", () => {
  it("is the encoder's output for the worked example, titled Example family", async () => {
    const encoded = (await encodeShareFragment(workedExample(), "Example family")).slice("data=".length);
    expect(gzipBytes(docData()), `the docs should show ${encoded}`).toEqual(gzipBytes(encoded));
    const decoded = await decodeShareFragment(`data=${docData()}`);
    expect(decoded).toEqual({ ok: true, pedigree: workedExample(), title: "Example family" });
  });

  it("has a JavaScript recipe that writes what a link carries", async () => {
    const section = DOC.slice(DOC.indexOf("### The `data` parameter"));
    const start = section.indexOf("```js") + "```js".length;
    const code = section.slice(start, section.indexOf("```", start));
    const pededitData = new Function(`${code}; return pededitData;`)() as (p: Pedigree, t: string) => Promise<string>;
    const data = await pededitData(workedExample(), "Recipe family");
    expect(await decodeShareFragment(`data=${data}`)).toEqual({ ok: true, pedigree: workedExample(), title: "Recipe family" });
  });
});
