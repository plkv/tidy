import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pixelAccents, mergeAccents } from "../shared/pixel-accents.js";

// A 160 x 100 frame: grey photo-like noise with an orange block in it.
function frame(block) {
  const pixels = new Uint8Array(160 * 100 * 3);
  for (let y = 0; y < 100; y++)
    for (let x = 0; x < 160; x++) {
      const i = (y * 160 + x) * 3;
      const inside = block && x >= 100 && x < 130 && y >= 30 && y < 70;
      const [r, g, b] = inside ? [252, 141, 4] : [110 + (x % 7), 100, 90];
      pixels.set([r, g, b], i);
    }
  return pixels;
}

test("a large strong colour in the picture is an accent, a muted photo is not", () => {
  const [accent, ...rest] = pixelAccents(frame(true), 3);
  assert.equal(rest.length, 0);
  assert.equal(accent.role, "accent");
  assert.equal(accent.hex, "#fc8d04");
  assert.deepEqual(pixelAccents(frame(false), 3), []);
});

test("a pixel accent joins the style colours, or turns a hidden text colour into an accent", () => {
  const styles = [
    { hex: "#ffffff", role: "background" },
    { hex: "#111111", role: "text" },
  ];
  assert.deepEqual(mergeAccents(styles, [{ hex: "#fc8d04", role: "accent" }]), [
    ...styles,
    { hex: "#fc8d04", role: "accent" },
  ]);
  assert.deepEqual(
    mergeAccents([{ hex: "#f6491a", role: "text" }], [{ hex: "#f04a20", role: "accent" }]),
    [{ hex: "#f6491a", role: "accent" }],
  );
  const full = ["#ffffff", "#eeeeee", "#000000", "#333333", "#666666"].map((hex, i) => ({
    hex,
    role: i < 2 ? "background" : "text",
  }));
  const merged = mergeAccents(full, [{ hex: "#fc8d04", role: "accent" }]);
  assert.equal(merged.length, 5);
  assert.equal(merged.at(-1).hex, "#fc8d04");
});

test("the extension's copy matches the shared reader", async () => {
  assert.equal(
    await readFile("extension/pixel-accents.js", "utf8"),
    await readFile("shared/pixel-accents.js", "utf8"),
  );
});
