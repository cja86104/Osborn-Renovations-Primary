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
