import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { markX } from "../src/marks.js";

test("a single mark is centred on its cell", () => {
  assert.equal(markX(120, 0, 1, 40), 120);
});

test("several marks stand side by side around the centre, as numbers", () => {
  const xs = [0, 1, 2].map((i) => markX(100, i, 3, 50));
  assert.deepEqual(xs, [79, 100, 121]);
  assert.ok(xs.every((x) => typeof x === "number"));
  assert.deepEqual([0, 1].map((i) => markX(100, i, 2, 50)), [89.5, 110.5]);
});

test("the editor turns the pixel string of px() into a number before placing marks", () => {
  const src = fs.readFileSync(new URL("../src/editor.js", import.meta.url), "utf8");
  assert.match(src, /markX\(Number\(X\)/);
  assert.doesNotMatch(src, /\(X \+ dx\)/);
});
