import { expect, test } from "bun:test";
import { TextRenderable } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";

test("OpenTUI initializes its native renderer", async () => {
  const terminal = await createTestRenderer({ width: 40, height: 8 });
  try {
    terminal.renderer.root.add(new TextRenderable(terminal.renderer, { content: "Robin" }));
    await terminal.renderOnce();
    expect(terminal.captureCharFrame()).toContain("Robin");
  } finally {
    await terminal.dispose();
  }
});
