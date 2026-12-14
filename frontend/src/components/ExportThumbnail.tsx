import { useEffect, useMemo, useState } from "react";
import { svgPixelSize } from "../io/svg/index";
import { keyBoxOf } from "../io/svg/keyPlacement";
import type { KeyPosition } from "../io/svg/types";
import { KEY_POSITION_LABELS, KEY_POSITIONS_READING_ORDER } from "../utils/keyPositionSetting";

/** The picker's squares, in CSS pixels. */
const SQUARE = 14;
const INSET = 2;

/**
 * Wait this long after the last option change before drawing the figure
 * again: toggling through options on a large pedigree would otherwise
 * decode one image per click.
 */
const REDRAW_DELAY_MS = 150;

/**
 * The figure the export will download, drawn small. With a key, each corner
 * of the picture and the middle of each edge is a button that moves the key
 * there; the key's own box is outlined where it is. An `<img>` of the file as a data URL, not inline SVG,
 * so the figure's pattern and clip-path ids cannot clash with the page's.
 */
export function ExportThumbnail({ svg, position, onPick, maxHeight }: {
  svg: string;
  /** Where the key is, or undefined when the figure has no key. */
  position: KeyPosition | undefined;
  onPick: (position: KeyPosition) => void;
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
  const key = position ? keyBoxOf(shown) : undefined;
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
      {position && (
        <div role="radiogroup" aria-label="Key position" className="absolute inset-0" data-testid="key-corner-picker">
          {KEY_POSITIONS_READING_ORDER.map(p => {
            const picked = p === position;
            const label = KEY_POSITION_LABELS[p].toLowerCase();
            // Where the key is, its own box, outlined; the others are small
            // squares at the picture's corners and the middles of its edges.
            const across = p.endsWith("left") ? { left: INSET } : p.endsWith("right") ? { right: INSET } : { left: `calc(50% - ${SQUARE / 2}px)` };
            const down = p.startsWith("top") ? { top: INSET } : p.startsWith("bottom") ? { bottom: INSET } : { top: `calc(50% - ${SQUARE / 2}px)` };
            const box = picked && key
              ? { left: pct(key.x, size.width), top: pct(key.y, size.height), width: pct(key.width, size.width), height: pct(key.height, size.height) }
              : { ...across, ...down, width: SQUARE, height: SQUARE };
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={picked}
                aria-label={`Key ${label}`}
                title={picked ? `Key: ${label}` : `Move the key to the ${label}`}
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
