// rvu visual identity — single source of truth
// Aurora palette: cyan-teal → violet → rose. Evokes "flashback / review / déjà vu"

import type { ActivityCategory } from "../data/classifier.js";

// Gradient stops (RGB triples)
const GRADIENT_START: [number, number, number] = [91, 224, 245];   // #5BE0F5 cyan-teal
const GRADIENT_MID:   [number, number, number] = [139, 91, 245];   // #8B5BF5 violet
const GRADIENT_END:   [number, number, number] = [245, 91, 140];   // #F55B8C rose

// Brand colors
export const ACCENT = "#8B5BF5";        // violet — borders, headings
export const ACCENT_SOFT = "#A78BF5";   // lighter violet
export const HIGHLIGHT = "#5BE0F5";      // cyan-teal — selection + search matches (harmonizes with violet)
export const HIGHLIGHT_SOFT = "#A7ECF5"; // faded cyan for subtle emphasis
export const COST = "#7BF5A0";          // mint-green — cost values (was gold; gold clashed with violet)
export const GOLD = COST;               // back-compat alias (deprecated, prefer COST)
export const DIM_BAR = "#2A2D3A";       // unfilled bar cells (blue-black, not neutral grey)
export const MUTED = "#6B7080";         // dim text/labels
export const SUCCESS = "#7BF5C2";       // mint — for 100% 1-shot, LIVE badges
export const WARN = "#F5D45B";          // amber (used sparingly)
export const DANGER = "#F55B8C";        // rose

// Section header colors — each module in the preview pane
export const SECTION_COLORS = {
  activity: "#F5D45B",        // gold
  model: "#D45BF5",           // magenta
  coreTools: "#5BE0F5",       // cyan-teal
  shellCommands: "#F5945B",   // coral
  mcpServers: "#7BF5C2",      // mint
};

// Per-activity category colors — aurora spectrum, semantic
export const CATEGORY_COLORS: Record<ActivityCategory, string> = {
  code:     "#5BE0F5",  // cyan-teal — hands-on making
  explore:  "#5BB3F5",  // sky blue  — scouting
  feat:     "#7BF5C2",  // mint      — new growth
  refactor: "#C5F55B",  // lime      — tidy
  test:     "#F5E05B",  // amber     — cautious verify
  debug:    "#F5945B",  // coral     — warning
  agents:   "#F55B8C",  // rose      — delegation
  plan:     "#8B5BF5",  // violet    — thinking
  vcs:      "#9B9FA3",  // cool grey — history
  build:    "#5BF5A0",  // emerald   — compile
  deploy:   "#D45BF5",  // magenta   — launch
  chat:     "#7A8088",  // muted grey — conversation
  misc:     "#5A6068",  // dark grey
};

function toHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")
  );
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function lerpTriple(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// rvu Aurora gradient: cyan-teal → violet → rose
// pct in [0, 1]. Midpoint at 0.5.
export function gradientColor(pct: number): string {
  const t = Math.max(0, Math.min(1, pct));
  const stop = t <= 0.5
    ? lerpTriple(GRADIENT_START, GRADIENT_MID, t / 0.5)
    : lerpTriple(GRADIENT_MID, GRADIENT_END, (t - 0.5) / 0.5);
  return toHex(...stop);
}

// Honor NO_COLOR standard (https://no-color.org)
export const NO_COLOR = Boolean(process.env.NO_COLOR);

export function c(color: string): string | undefined {
  return NO_COLOR ? undefined : color;
}
