import { expect, test } from "bun:test";
import path from "node:path";

function run(...args: string[]) {
  return Bun.spawnSync([process.execPath, path.join(import.meta.dir, "../src/main.ts"), ...args]);
}

test("help separates provider reads from the interactive import steps", () => {
  const { stdout, stderr, exitCode } = run("--help");
  expect(exitCode).toBe(0);
  expect(stderr.toString()).toBe("");
  const help = stdout.toString();
  expect(help).toContain("ordered playlist entries");
  expect(help).toMatch(/Enter\s+Sign in/);
  expect(help).toMatch(/Enter\s+Preview import.*p to preview or Enter to retry/);
  expect(help).toMatch(/i\s+Confirm import.*Down or Tab.*Enter to save/);
});

test("a bad NetEase playlist ID points to the command that lists valid IDs", () => {
  const { stdout, stderr, exitCode } = run("netease", "tracks", "invalid-id");
  expect(exitCode).toBe(2);
  expect(stdout.toString()).toBe("");
  expect(stderr.toString()).toContain("Use an ID from the netease playlists command.");
});
