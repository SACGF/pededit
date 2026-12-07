import { useEffect, useState } from "react";

/**
 * Below Tailwind's `lg` (1024px) the editor uses its small-screen layout:
 * the left sidebar behind a menu button, the side panel a sheet under
 * the canvas. The classes do the layout (`lg:` / `max-lg:`); this is for what
 * CSS cannot do, such as not mounting the minimap. A phone on its side is
 * about 850px wide, so it counts as small too.
 */
const SMALL_SCREEN = "(max-width: 1023px)";

/**
 * A small screen on its side and short, a phone held sideways: the side
 * panel is a column beside the chart, open or shut to a rail, since there is
 * width to spare and no height (#255). A tablet held upright is not short, so
 * it keeps the sheet. The `side:` variant in `index.css` is the same query.
 */
const SIDE_PANEL = "(max-width: 1023px) and (orientation: landscape) and (max-height: 500px)";

/** The answer now, for an event handler that does not need to redraw when it changes. */
export function isSmallScreen(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(SMALL_SCREEN).matches;
}

function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(media).matches);
  useEffect(() => {
    const query = window.matchMedia?.(media);
    if (!query) return;
    const onChange = () => setMatches(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [media]);
  return matches;
}

export function useSmallScreen(): boolean {
  return useMediaQuery(SMALL_SCREEN);
}

/** A phone on its side (`SIDE_PANEL`): the side panel beside the chart. */
export function useSidePanel(): boolean {
  return useMediaQuery(SIDE_PANEL);
}
