/**
 * jspdf and svg2pdf.js are imported when a PDF is exported, not with the
 * app: with their compression libraries they would be a quarter of the
 * script every page load parses.
 */

/** Page margin, in points. */
const PAGE_MARGIN_PT = 30;
// The figure's size when the SVG states none.
const FALLBACK_WIDTH = 400;
const FALLBACK_HEIGHT = 300;

export async function exportPdf(svgString: string, _title: string): Promise<Blob> {
  // Parse SVG dimensions from the string
  const match = svgString.match(/width="(\d+\.?\d*)"[^>]*height="(\d+\.?\d*)"/);
  const svgWidth  = match ? parseFloat(match[1]!) : FALLBACK_WIDTH;
  const svgHeight = match ? parseFloat(match[2]!) : FALLBACK_HEIGHT;

  const [{ default: jsPDF }] = await Promise.all([
    import("jspdf"),
    import("svg2pdf.js"), // jsPDF plugin for SVG rendering: adds pdf.svg()
  ]);

  // Fit to A4, landscape if wider than tall
  const landscape = svgWidth > svgHeight;
  const pdf = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt" });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = PAGE_MARGIN_PT;
  const scale = Math.min((pageW - margin * 2) / svgWidth, (pageH - margin * 2) / svgHeight);

  const parser = new DOMParser();
  const svgEl = parser.parseFromString(svgString, "image/svg+xml").documentElement;
  await pdf.svg(svgEl, { x: margin, y: margin, width: svgWidth * scale, height: svgHeight * scale });

  return pdf.output("blob");
}
