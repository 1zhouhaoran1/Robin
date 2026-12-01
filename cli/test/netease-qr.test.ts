import { expect, test } from "bun:test";
import QRCode from "qrcode";
import { renderTerminalQr } from "../src/features/platform-sign-in/netease-command.ts";

const qrText = "https://example.invalid/synthetic";
const expectedWidth = QRCode.create(qrText, { errorCorrectionLevel: "M" }).modules.size + 8;

test("the terminal QR preserves a four-module quiet zone and does not print the payload", () => {
  const output = renderTerminalQr(qrText, 80, 45);
  const lines = output.split("\n");
  expect(lines).toHaveLength(Math.ceil(expectedWidth / 2));
  expect(output).not.toContain(qrText);
  expect(lines[0]).toBe("\x1b[38;2;255;255;255;48;2;255;255;255m" + "▀".repeat(expectedWidth) + "\x1b[0m");
  expect(lines.every((line) => (line.match(/▀/g) ?? []).length === expectedWidth)).toBe(true);
});

test("the terminal QR asks for more room before drawing a clipped symbol", () => {
  expect(() => renderTerminalQr(qrText, expectedWidth, 45)).toThrow("Resize the terminal");
  expect(() => renderTerminalQr(qrText, 80, 4)).toThrow("Resize the terminal");
});
