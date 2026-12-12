import { Resvg } from "@resvg/resvg-js";
import { CSS_PX_PER_INCH, setPngDpi } from "../svg/pngDpi";
import { svgPixelSize } from "../svg/pngExporter";

/**
 * PNG on the server (#280): the figure's SVG drawn by resvg with Liberation
 * Sans, bundled in `fonts/` (SIL Open Font License, `fonts/OFL.txt`), so a
 * PNG looks the same on any server, whatever fonts it has. Liberation Sans
 * has Arial's widths, which the labels' sizes are measured for. The fonts
 * are found beside this file: `src/io/render/fonts/` in the tests, and
 * `dist-render/fonts/`, where the build copies them, beside `render.mjs`.
 */

const FONT_FILES = ["Regular", "Bold", "Italic", "BoldItalic"].map(style =>
  decodeURIComponent(new URL(`./fonts/LiberationSans-${style}.ttf`, import.meta.url).pathname));

/**
 * The most pixels a server PNG has: a figure that would be larger at the
 * chosen resolution is drawn at a lower one that fits, at the same printed
 * size. 25 megapixels is a 1700 x 1700 px figure at 300 dpi, a few MB.
 */
export const MAX_SERVER_PNG_AREA = 25_000_000;

/** The PNG of `svg` at `dpi`, or lower to fit `MAX_SERVER_PNG_AREA`, with that dpi recorded in it. */
export function svgToPng(svg: string, dpi: number): { png: Uint8Array; dpi: number } {
  const size = svgPixelSize(svg);
  let scale = dpi / CSS_PX_PER_INCH;
  if (size && size.width * size.height * scale * scale > MAX_SERVER_PNG_AREA) {
    scale = Math.sqrt(MAX_SERVER_PNG_AREA / (size.width * size.height));
  }
  const drawnDpi = Math.round(scale * CSS_PX_PER_INCH);
  const resvg = new Resvg(svg, {
    fitTo: { mode: "zoom", value: drawnDpi / CSS_PX_PER_INCH },
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: "Liberation Sans",
      sansSerifFamily: "Liberation Sans",
    },
    background: "white",
  });
  return { png: setPngDpi(resvg.render().asPng(), drawnDpi), dpi: drawnDpi };
}
