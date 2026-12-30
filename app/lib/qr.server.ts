/** The QR code a customer scans (Phase 5B). Drawn on the server, so its package never reaches the browser. */
import QRCode from "qrcode";

/** The blank edge a camera needs around a code, in squares. */
const QUIET = 4;

/** A code holding `text`, as one path of 1×1 squares in a `size` × `size` box, quiet edge included. */
export function qrCode(text: string): { size: number; path: string } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const dark = (x: number, y: number) => x < modules.size && modules.get(y, x) !== 0;
  let path = "";
  for (let y = 0; y < modules.size; y += 1) {
    for (let x = 0; x < modules.size; x += 1) {
      if (!dark(x, y)) continue;
      const from = x;
      while (dark(x + 1, y)) x += 1;
      const width = String(x - from + 1);
      path += `M${String(from + QUIET)} ${String(y + QUIET)}h${width}v1h-${width}z`;
    }
  }
  return { size: modules.size + QUIET * 2, path };
}
