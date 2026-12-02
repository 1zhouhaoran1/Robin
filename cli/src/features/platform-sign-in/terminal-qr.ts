import QRCode from "qrcode";

interface TerminalQrCell {
  readonly topDark: boolean;
  readonly bottomDark: boolean;
}

/** Pack two QR modules per terminal cell, including the four-module quiet zone. */
export function createTerminalQr(content: string): { width: number; lines: TerminalQrCell[][] } {
  const qr = QRCode.create(content, { errorCorrectionLevel: "M" });
  const quietZone = 4;
  const width = qr.modules.size + 2 * quietZone;

  const isDark = (row: number, column: number): boolean => {
    const y = row - quietZone;
    const x = column - quietZone;
    return x >= 0 && y >= 0 && x < qr.modules.size && y < qr.modules.size && Boolean(qr.modules.get(y, x));
  };

  const lines: TerminalQrCell[][] = [];
  for (let row = 0; row < width; row += 2) {
    const cells: TerminalQrCell[] = [];
    for (let column = 0; column < width; column++) {
      cells.push({ topDark: isDark(row, column), bottomDark: isDark(row + 1, column) });
    }
    lines.push(cells);
  }
  return { width, lines };
}

export function renderTerminalQr(content: string, columns: number, rows: number): string {
  const qr = createTerminalQr(content);
  if (columns <= qr.width || rows < qr.lines.length + 2) {
    throw new Error("Resize the terminal to fit the sign-in code, then run the command again.");
  }

  const colors = [
    "\x1b[38;2;255;255;255;48;2;255;255;255m",
    "\x1b[38;2;255;255;255;48;2;0;0;0m",
    "\x1b[38;2;0;0;0;48;2;255;255;255m",
    "\x1b[38;2;0;0;0;48;2;0;0;0m",
  ] as const;
  const output = qr.lines.map((cells) => {
    let line = "";
    let previous = -1;
    for (const { topDark, bottomDark } of cells) {
      const color = (topDark ? 2 : 0) + (bottomDark ? 1 : 0);
      if (color !== previous) line += colors[color];
      line += "▀";
      previous = color;
    }
    return line + "\x1b[0m";
  });
  return output.join("\n");
}
