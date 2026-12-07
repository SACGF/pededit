import { useEffect, useMemo, useState } from "react";
import { svgPixelSize } from "../io/svg/index";
import { KEY_POSITIONS, keyBoxOf } from "../io/svg/keyPlacement";
import type { KeyPosition } from "../io/svg/types";

const CORNER_LABELS: Record<KeyPosition, string> = {
  "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right",
};

/**
 * Wait this long after the last option change before drawing the figure
 * again: toggling through options on a large pedigree would otherwise
 * decode one image per click.
 */
const REDRAW_DELAY_MS = 150;

/**
 * The figure the export will download, drawn small. With a key, each corner
 * of the picture is a button that moves the key there; the key's own box is
 * outlined in the corner it is in. An `<img>` of the file as a data URL, not inline SVG,
 * so the figure's pattern and clip-path ids cannot clash with the page's.
 */
export function ExportThumbnail({ svg, corner, onPick, maxHeight }: {
  svg: string;
  /** The corner the key is in, or undefined when the figure has no key. */
  corner: KeyPosition | undefined;
  onPick: (corner: KeyPosition) => void;
  /** CSS pixels: the picture is scaled to fit this height and the dialog's width. */
  maxHeight: number;
}) {
  const [shown, setShown] = useState(svg);
  useEffect(() => {
    if (svg === shown) return;
    const timer = setTimeout(() => setShown(svg), REDRAW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [svg, shown]);

  const url = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(shown)}`, [shown]);

  const size = svgPixelSize(shown);
  if (!size) return null;
  const key = corner ? keyBoxOf(shown) : undefined;
  const pct = (n: number, of: number) => `${(n / of) * 100}%`;
  // Never drawn larger than the file itself, so a family of three is not blown up.
  const width = `min(100%, ${(maxHeight * size.width) / size.height}px, ${size.width}px)`;

  return (
    <div
      className="relative mx-auto border border-gray-200"
      style={{ width, aspectRatio: `${size.width} / ${size.height}` }}
      data-testid="export-thumbnail"
    >
      <img src={url} alt="The figure as it will be exported" className="absolute inset-0 w-full h-full" draggable={false} />
      {corner && (
        <div role="radiogroup" aria-label="Key position" className="absolute inset-0" data-testid="key-corner-picker">
          {KEY_POSITIONS.map(p => {
            const picked = p === corner;
            const top = p.startsWith("top");
            const left = p.endsWith("left");
            // The key's corner is its own box, outlined; the others are small
            // squares at the picture's corners.
            const box = picked && key
              ? { left: pct(key.x, size.width), top: pct(key.y, size.height), width: pct(key.width, size.width), height: pct(key.height, size.height) }
              : { [left ? "left" : "right"]: 2, [top ? "top" : "bottom"]: 2, width: 14, height: 14 };
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={picked}
                aria-label={`Key ${CORNER_LABELS[p].toLowerCase()}`}
                title={picked ? `Key: ${CORNER_LABELS[p].toLowerCase()}` : `Move the key to the ${CORNER_LABELS[p].toLowerCase()}`}
                data-key-corner={p}
                onClick={() => onPick(p)}
                style={box}
                className={`absolute ${picked
                  ? "outline outline-1 outline-black outline-offset-1"
                  : "bg-white border border-gray-400 hover:border-black hover:bg-gray-100"}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
