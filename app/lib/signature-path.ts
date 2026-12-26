/**
 * Drawn signatures, browser-safe (Phase 4, spec §8–§9). A signature is stored as SVG path data in whatever size the
 * pad had; fitSignature reads it (M, L, C, Q and Z, absolute or relative) and scales it to a box by its own bounds, so
 * it looks the same from a phone or a desktop. Null when it isn't a drawing: unreadable, or no more than a dot.
 */
const ARGS: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6 };

type Segment = { command: string; points: number[] };

function readPath(path: string): Segment[] | null {
  const tokens = path.match(/[MmLlCcQqZz]|-?(?:\d+(?:\.\d+)?|\.\d+)/g) ?? [];
  // Anything the tokens don't account for, other than separators, makes it unreadable.
  if (path.replace(/[MmLlCcQqZz]|-?(?:\d+(?:\.\d+)?|\.\d+)/g, "").replace(/[ ,]/g, "") !== "") return null;
  const segments: Segment[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let i = 0;
  while (i < tokens.length) {
    const letter = tokens[i] ?? "";
    if (!/[A-Za-z]/.test(letter)) return null;
    i += 1;
    let command = letter.toUpperCase();
    if (segments.length === 0 && command !== "M") return null;
    if (command === "Z") {
      segments.push({ command, points: [] });
      [x, y] = [startX, startY];
      continue;
    }
    const relative = letter !== command;
    const count = ARGS[command] ?? 0;
    let first = true;
    while (first || (i < tokens.length && !/[A-Za-z]/.test(tokens[i] ?? ""))) {
      const args = tokens.slice(i, i + count).map(Number);
      if (args.length !== count || args.some((n) => !Number.isFinite(n))) return null;
      i += count;
      const points = args.map((n, at) => (relative ? n + (at % 2 === 0 ? x : y) : n));
      [x, y] = [points[count - 2] ?? 0, points[count - 1] ?? 0];
      if (command === "M") [startX, startY] = [x, y];
      segments.push({ command, points });
      // Points after a move's first pair are lines.
      if (command === "M") command = "L";
      first = false;
    }
  }
  return segments;
}

/** The drawing as an absolute path inside a width × height box, at the bottom left, or null when it can't be read. */
export function fitSignature(path: string, width: number, height: number): string | null {
  const segments = readPath(path);
  if (segments === null || !segments.some((s) => s.command !== "M" && s.command !== "Z")) return null;
  const xs = segments.flatMap((s) => s.points.filter((_, i) => i % 2 === 0));
  const ys = segments.flatMap((s) => s.points.filter((_, i) => i % 2 === 1));
  const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
  const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity);
  const [left, top, spanX, spanY] = [least(xs), least(ys), most(xs) - least(xs), most(ys) - least(ys)];
  if (spanX === 0 && spanY === 0) return null;
  // One unit of margin on every side keeps the pen's width inside the box.
  const scale = Math.min(spanX === 0 ? Infinity : (width - 2) / spanX, spanY === 0 ? Infinity : (height - 2) / spanY);
  const drop = height - 1 - spanY * scale;
  const place = (n: number, i: number) => (i % 2 === 0 ? 1 + (n - left) * scale : drop + (n - top) * scale).toFixed(2);
  return segments.map((s) => `${s.command}${s.points.map(place).join(" ")}`).join("");
}

export type Point = { x: number; y: number };
export type Stroke = Point[];

/** The longest drawing Postgres stores (sign_document). */
export const DRAWING_MAX = 20000;
/** Ink, in CSS pixels, below which a drawing is a tap or a slip rather than a signature. */
const MIN_INK = 30;

const num = (n: number) => String(Math.round(n * 10) / 10);

function strokePath(stroke: Stroke, every: number): string {
  const [first] = stroke;
  if (first === undefined) return "";
  const rest = stroke.slice(1).filter((_, i, all) => i % every === 0 || i === all.length - 1);
  const line = rest.length === 0 ? [{ x: first.x + 0.5, y: first.y }] : rest;
  return `M${num(first.x)} ${num(first.y)}${line.map((p) => `L${num(p.x)} ${num(p.y)}`).join("")}`;
}

/**
 * What was drawn on the pad as path data. A drawing too long to store keeps every stroke and thins the points along
 * them; past that (thousands of taps), the last strokes go.
 */
export function strokesToPath(strokes: Stroke[]): string {
  let path = "";
  for (let every = 1; every <= 1024; every *= 2) {
    path = strokes.map((s) => strokePath(s, every)).join("");
    if (path.length <= DRAWING_MAX) return path;
  }
  return path.slice(0, path.lastIndexOf("M", DRAWING_MAX - 1));
}

/** Whether enough was drawn to be a signature. */
export function hasInk(strokes: Stroke[]): boolean {
  let ink = 0;
  for (const s of strokes) {
    s.forEach((p, i) => {
      const before = s[i - 1];
      if (before !== undefined) ink += Math.hypot(p.x - before.x, p.y - before.y);
    });
  }
  return ink >= MIN_INK;
}
