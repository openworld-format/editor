import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World, readWorld, blankWorld, DMShape as S } from "../src/model.js";

const brack = () => readWorld(fs.readFileSync(new URL("../demo/brackenford.owf", import.meta.url), "utf8"));

test("reads and writes back unchanged", () => {
  const text = fs.readFileSync(new URL("../demo/brackenford.owf", import.meta.url), "utf8");
  const { doc, indent, newline } = readWorld(text);
  assert.equal(JSON.stringify(doc, null, indent) + (newline ? "\n" : ""), text);
});

test("square room: paint grows left and up, origin and children follow", () => {
  const w = new World(blankWorld({ title: "Keep" }));
  const root = w.root;
  const hall = w.addLocation({ name: "Hall", parent: root.id, kind: "square" });
  w.placeAt(hall.id, 2, 2);
  w.paint(hall.id, [{ x: 1, y: 0, c: "." }, { x: 0, y: 1, c: "." }]);
  assert.equal(hall.shape, "..\n.");
  assert.deepEqual(hall.origin, { x: 2, y: 2 });
  w.paint(hall.id, [{ x: -1, y: -1, c: "." }]);
  assert.equal(hall.shape, ".\n ..\n .");
  assert.deepEqual(hall.origin, { x: 1, y: 1 });
  // beyond the level's edge: the level moves so origins stay >= 0
  w.paint(hall.id, [{ x: -3, y: 0, c: "." }]);
  assert.deepEqual(hall.origin, { x: 0, y: 1 });
});

test("door to a new sibling room across the wall", () => {
  const w = new World(blankWorld({ title: "Keep" }));
  const hall = w.addLocation({ name: "Hall", parent: w.root.id, kind: "square" });
  w.placeAt(hall.id, 0, 0);
  w.paint(hall.id, [{ x: 1, y: 0, c: "." }, { x: 2, y: 0, c: "." }]);
  const p = w.addPassage({ fromId: hall.id, x: 2, y: 0, side: "right", nature: "door", target: { sibling: "Kitchen" } });
  const kitchen = w.get(p.b);
  assert.equal(kitchen.parent, w.root.id);
  assert.deepEqual(kitchen.origin, { x: 3, y: 0 });
  assert.equal(hall.shape, "..D".replace("D", S.glyphFor(hall.legend, p.id)));
  assert.ok(w.derives(p, "a") && w.derives(p, "b"), "both directions come from the plans");
  assert.equal(p.side_a, undefined);
  // erasing the door's cell in the hall: the hall's side must now be written
  w.paint(hall.id, [{ x: 2, y: 0, c: "." }]);
  assert.equal(hall.legend, undefined);
});

test("hex room keeps shifted rows on odd rows of the level", () => {
  const w = new World(blankWorld({ title: "Vale" }));
  w.kinds.set(w.root.id, "hex");
  const wood = w.addLocation({ name: "Wood", parent: w.root.id, kind: "hex" });
  w.placeAt(wood.id, 3, 1);
  assert.equal(wood.shape, ">.");
  w.paint(wood.id, [{ x: 0, y: -1, c: "." }]); // a row above: the room grows by two rows
  assert.equal(wood.origin.y % 2, 1);
  const sh = S.parse(wood.shape);
  assert.ok(sh.hex);
  w.placeAt(w.addLocation({ name: "Ford", parent: w.root.id }).id, 0, 0);
  assert.ok(S.parse(w.get("ford").shape).hex, "a one-row hex room still reads as hex");
});

test("stairs to a new place line up", () => {
  const w = new World(blankWorld({ title: "Inn" }));
  const ground = w.addLocation({ name: "Ground floor", parent: w.root.id, kind: "square" });
  const bar = w.addLocation({ name: "Bar", parent: ground.id });
  w.placeAt(bar.id, 4, 4);
  const p = w.addPassage({ fromId: bar.id, x: 0, y: 0, side: null, vertical: "up", nature: "stairs", target: { place: "Upper floor", room: "Landing" } });
  const landing = w.get(p.b);
  assert.equal(w.get(landing.parent).name, "Upper floor");
  assert.equal(w.get(landing.parent).parent, w.root.id);
  assert.deepEqual(landing.origin, { x: 4, y: 4 });
  assert.equal(p.side_a.direction, "up");
  assert.equal(p.side_b.direction, "down");
});

test("delete takes children and passages, cleans references and plans", () => {
  const { doc } = brack();
  const w = new World(doc);
  const loc = w.doc.objects.find((o) => o.type === "location" && w.passagesOf(o.id).length && o.shape && o.legend);
  const { gone } = w.removal(loc.id);
  w.remove(loc.id);
  for (const o of gone) assert.equal(w.get(o.id), undefined);
  for (const l of w.doc.objects) for (const id of Object.values(l.legend || {})) assert.ok(w.get(id), `legend of ${l.id} points at ${id}`);
  assert.notEqual(w.newId(loc.name), loc.id);
});

test("upgrade from 0.4 renames an underscore key", () => {
  const w = new World({ format: "openworld", version: "0.3", world: { title: "x" }, objects: [
    { id: "r", type: "location", shape: "._", legend: { _: "t" } }, { id: "t", type: "trap", parent: "r" },
    { id: "d", type: "passage", nature: "door", a: "r", b: "r2" }, { id: "r2", type: "location", parent: "r" }] });
  const notes = w.upgrade();
  assert.equal(w.doc.version, "0.5");
  assert.equal(w.get("d").closure, "open");
  assert.ok(!w.get("r").shape.includes("_"));
  assert.equal(notes.length, 3);
});

test("hex: a door to a new sibling room across a hex side", () => {
  const w = new World(blankWorld({ title: "Vale", size: 1, unit: "mi" }));
  w.kinds.set(w.root.id, "hex");
  const a = w.addLocation({ name: "Wood", parent: w.root.id, kind: "hex" });
  w.placeAt(a.id, 2, 2);
  w.paint(a.id, [{ x: 1, y: 0, c: "." }, { x: 0, y: 1, c: "." }, { x: 1, y: 1, c: "." }]);
  const p = w.addPassage({ fromId: a.id, x: 1, y: 1, side: "down-right", nature: "path", target: { sibling: "Ford" } });
  const ford = w.get(p.b);
  assert.ok(ford.origin, "placed");
  assert.deepEqual(ford.origin, { x: 4, y: 4 }, "down-right of a shifted row");
  assert.ok(w.derives(p, "a") && w.derives(p, "b"));
});
