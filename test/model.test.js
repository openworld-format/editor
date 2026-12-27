import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World, readWorld, blankWorld, FORMAT_VERSION, UPGRADE_SENTENCES, DMShape as S } from "../src/model.js";
import { LOCALES } from "../src/locales.js";
import { upgrade as coreUpgrade } from "openworld-core";
import { parseTravelHours, parseTravelChance, travelFrom, dayFrom, usedWith, ATTITUDES, lightFrom, usualReaches, isSource, FIELDS, lightSplit, lightHalfWith, isHalves, ruleNotes, isCondition } from "../src/fields.js";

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

test("stairs down to a new room on no level: the room gets a plan of its own, with the stairs", () => {
  const w = new World(blankWorld({ title: "Keep" }));
  const hall = w.addLocation({ name: "Hall", parent: w.root.id, kind: "square" });
  w.placeAt(hall.id, 0, 0);
  w.paint(hall.id, [{ x: 1, y: 0, c: "." }, { x: 2, y: 0, c: "." }, { x: 2, y: 1, c: "." }]);
  const p = w.addPassage({ fromId: hall.id, cells: [[2, 0], [2, 1]], side: null, vertical: "down", nature: "stairs", target: { sibling: "Cellar" } });
  const cellar = w.get(p.b);
  assert.equal(cellar.origin, undefined);
  const g = cellar.legend && Object.entries(cellar.legend).find(([, v]) => v === p.id || v?.id === p.id);
  assert.ok(g, "the stairs are in the cellar's legend");
  assert.equal(cellar.shape, `${g[0]}\n${g[0]}`);
  assert.equal(p.side_b.direction, "up");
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
  assert.equal(w.doc.version, FORMAT_VERSION);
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

test("a door along a whole wall, between two rooms that exist", () => {
  const w = new World(blankWorld({ title: "Flat" }));
  const a = w.addLocation({ name: "Lobby", parent: w.root.id, kind: "square" });
  w.placeAt(a.id, 0, 0);
  w.paint(a.id, [0, 1, 2].flatMap((y) => [0, 1].map((x) => ({ x, y, c: "." }))));
  const b = w.addLocation({ name: "Salon", parent: w.root.id, kind: "square" });
  w.placeAt(b.id, 2, 0);
  w.paint(b.id, [0, 1, 2].map((y) => ({ x: 0, y, c: "." })));
  const p = w.addPassage({ fromId: a.id, cells: [[1, 0], [1, 1], [1, 2]], side: "right", nature: "opening", target: { existing: b.id } });
  const ga = S.glyphFor(a.legend, p.id), gb = S.glyphFor(b.legend, p.id);
  assert.equal(a.shape, `.${ga}\n.${ga}\n.${ga}`);
  assert.equal(b.shape, `${gb}\n${gb}\n${gb}`);
  assert.ok(w.derives(p, "a") && w.derives(p, "b"));
});

test("a door in a corner keeps the wall it was put on", () => {
  const w = new World(blankWorld({ title: "Flat" }));
  const a = w.addLocation({ name: "Lobby", parent: w.root.id, kind: "square" });
  w.placeAt(a.id, 0, 0);
  w.paint(a.id, [{ x: 1, y: 0, c: "." }, { x: 0, y: 1, c: "." }, { x: 1, y: 1, c: "." }]);
  const p = w.addPassage({ fromId: a.id, x: 0, y: 0, side: "up", nature: "door", target: { sibling: "Hall" } });
  // the new room above it says which wall; with no room across, the written direction does
  assert.ok(w.derives(p, "a"));
  const q = w.addPassage({ fromId: a.id, x: 1, y: 1, side: "right", nature: "door", target: { place: "Garden", room: "Lawn", kind: "hex" } });
  assert.equal(q.side_a.direction, "e");
});

test("stairs to a floor that exists: the room at the same spot, both ends drawn", () => {
  const w = new World(blankWorld({ title: "House" }));
  const f1 = w.addLocation({ name: "First floor", parent: w.root.id, kind: "square" });
  const f2 = w.addLocation({ name: "Second floor", parent: w.root.id, kind: "square" });
  const hall = w.addLocation({ name: "Hall", parent: f1.id, kind: "square" });
  w.placeAt(hall.id, 0, 0);
  w.paint(hall.id, [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => ({ x, y, c: "." }))));
  const landing = w.addLocation({ name: "Landing", parent: f2.id, kind: "square" });
  w.placeAt(landing.id, 0, 0);
  w.paint(landing.id, [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => ({ x, y, c: "." }))));
  const p = w.addPassage({ fromId: landing.id, cells: [[1, 1], [1, 2]], vertical: "down", nature: "stairs", target: { existing: f1.id } });
  assert.equal(p.b, hall.id, "the room of the floor below");
  assert.deepEqual(S.cells(S.parse(hall.shape), S.glyphFor(hall.legend, p.id)), [[1, 1], [1, 2]]);
  assert.equal(p.side_a.direction, "down");
  assert.equal(p.side_b.direction, "up");
});

test("moving places: a building put around the flat", () => {
  const w = new World(blankWorld({ title: "Test" }));
  const flat = w.addLocation({ name: "Flat", parent: w.root.id, kind: "square" });
  const building = w.addLocation({ name: "Building", parent: flat.id, kind: "square" });
  assert.equal(w.reparent(flat.id, building.id), false, "not inside itself");
  assert.ok(w.reparent(building.id, w.root.id));
  assert.ok(w.reparent(flat.id, building.id));
  assert.equal(flat.parent, building.id);
  assert.equal(building.parent, w.root.id);
  const floor = w.wrap(flat.id, "Third floor");
  assert.equal(flat.parent, floor.id);
  assert.equal(floor.parent, building.id);
  assert.deepEqual(w.sameName("flat", "x").map((o) => o.id), [flat.id]);
});

test("stairs against a wall still go down", () => {
  const w = new World(blankWorld({ title: "House" }));
  const r = w.addLocation({ name: "Landing", parent: w.root.id, kind: "square" });
  w.placeAt(r.id, 0, 0);
  w.paint(r.id, [{ x: 1, y: 0, c: "." }]);
  const p = w.addPassage({ fromId: r.id, x: 1, y: 0, vertical: "down", nature: "stairs", target: { place: "Cellar", room: "Stair foot" } });
  assert.equal(p.side_a.direction, "down");
  assert.equal(p.side_b.direction, "up");
});

test("upgrade to 0.6 names the stairs that leave the wall for the floor", () => {
  const w = new World({ format: "openworld", version: "0.5", world: { title: "x" }, objects: [
    { id: "r", type: "location", shape: ".S.\n...", legend: { S: "s" } }, { id: "r2", type: "location", parent: "r" },
    { id: "s", type: "passage", name: "Back stairs", nature: "stairs", a: "r", b: "r2", side_a: { direction: "up" }, side_b: { direction: "down" } }] });
  const notes = w.upgrade();
  assert.equal(w.doc.version, FORMAT_VERSION);
  assert.ok(notes.some((n) => String(n[1]).includes("Back stairs")));
});

test("upgrade to 0.7 takes the story out of the world", () => {
  const w = new World({ format: "openworld", version: "0.6", world: { title: "x" }, objects: [
    { id: "r", type: "location" },
    { id: "c", type: "clue", parent: "r", content: "a rumour", targets: ["r", "ev"], node: "n1", leads_to: ["n2"] },
    { id: "q", type: "quest" }, { id: "n1", type: "node", parent: "q", locations: ["r"] }, { id: "n2", type: "node", parent: "q" },
    { id: "ev", type: "event", parent: "n2", trigger: "a messenger" }] });
  const notes = w.upgrade();
  assert.equal(w.doc.version, FORMAT_VERSION);
  assert.deepEqual(w.doc.objects.map((o) => o.id), ["r", "c"]);
  assert.deepEqual(w.get("c").targets, ["r"]);
  assert.equal(w.get("c").leads_to, undefined);
  assert.deepEqual(w.story.objects.map((o) => o.id), ["q", "n1", "n2", "ev"]);
  assert.deepEqual(w.story.clues, [{ clue: "c", node: "n1", leads_to: ["n2"] }]);
  assert.ok(notes.some((n) => n[0].startsWith("The story")));
});

test("levels: a new one on top, rooms drawn per level, stairs to a room above", () => {
  const w = new World(blankWorld({ title: "Inn" }));
  const inn = w.addLocation({ name: "Inn", parent: w.root.id, kind: "square" });
  const common = w.addLocation({ name: "Common room", parent: inn.id, kind: "square" });
  w.placeAt(common.id, 0, 0);
  w.paint(common.id, [{ x: 1, y: 0, c: "." }, { x: 2, y: 0, c: "." }]);
  const up = w.addLevel(inn.id, "Upper floor", "Ground floor");
  assert.deepEqual(inn.levels.map((l) => l.name), ["Ground floor", "Upper floor"]);
  assert.equal(common.level, "ground-floor");
  // on the upper floor, the same cells are free
  assert.equal(w.occupancy(inn.id, up).size, 0);
  assert.equal(w.occupancy(inn.id, "ground-floor").size, 3);
  // stairs up from the common room make a room on the floor above, at the same spot
  const p = w.addPassage({ fromId: common.id, x: 2, y: 0, vertical: "up", nature: "stairs", target: { sibling: "Hallway" } });
  const hall = w.get(p.b);
  assert.equal(hall.level, up);
  assert.deepEqual(hall.origin, { x: 2, y: 0 });
  // a room moved onto the other's cells, on another level, is not in the way
  assert.equal(w.move(hall.id, -1, 0), true);
  // levels: renamed, reordered, removed when empty
  w.renameLevel(inn.id, up, "Rooms");
  assert.equal(inn.levels[1].name, "Rooms");
  assert.equal(w.removeLevel(inn.id, up), false);
  const attic = w.addLevel(inn.id, "Attic");
  w.moveLevel(inn.id, attic, -1);
  assert.deepEqual(inn.levels.map((l) => l.key), ["ground-floor", "attic", "upper-floor"]);
  assert.equal(w.removeLevel(inn.id, attic), true);
  assert.equal(inn.levels.length, 2);
});

test("upgrade to 0.8 puts rooms joined by stairs on levels", () => {
  const w = new World({ format: "openworld", version: "0.7", world: { title: "x" }, objects: [
    { id: "inn", type: "location" },
    { id: "common", type: "location", parent: "inn", shape: "...", origin: { x: 0, y: 0 } },
    { id: "kitchen", type: "location", parent: "inn", shape: "..", origin: { x: 3, y: 0 } },
    { id: "hall", type: "location", parent: "inn", shape: "...", origin: { x: 0, y: 0 } },
    { id: "d", type: "passage", nature: "door", a: "common", b: "kitchen", side_a: { direction: "e" }, side_b: { direction: "w" } },
    { id: "s", type: "passage", nature: "stairs", a: "common", b: "hall", side_a: { direction: "up" }, side_b: { direction: "down" } }] });
  const notes = w.upgrade({ levelName: (i) => `Floor ${i}` });
  assert.equal(w.doc.version, FORMAT_VERSION);
  assert.deepEqual(w.get("inn").levels, [{ key: "level-1", name: "Floor 0" }, { key: "level-2", name: "Floor 1" }]);
  assert.deepEqual(["common", "kitchen", "hall"].map((id) => w.get(id).level), ["level-1", "level-1", "level-2"]);
  assert.ok(notes.some((n) => String(n[0]).includes("levels")));
});

test("a world whose origins are not whole numbers is refused", () => {
  const doc = blankWorld({ title: "Keep" });
  doc.objects.push({ id: "hall", type: "location", name: "Hall", parent: doc.objects[0].id, shape: ".", origin: { x: '"><img src=x>', y: 0 } });
  assert.throws(() => readWorld(JSON.stringify(doc)), /not a valid/);
  doc.objects[1].origin = { x: 1, y: 0 };
  assert.equal(readWorld(JSON.stringify(doc)).doc.objects.length, 2);
});

// ---------- maps that join up with themselves (SPEC §8.10) ----------

const round = (form, size) => {
  const w = new World(blankWorld({ title: "Orb" }));
  w.setSurface(w.root.id, form, size);
  const room = (name) => w.addLocation({ name, parent: w.root.id });
  return { w, room, pid: w.root.id };
};

test("a cylinder: a door across the join, with its directions", () => {
  const { w, room } = round("cylinder", 12);
  const a = room("West"), b = room("East");
  assert.equal(w.levelKind(w.root.id), "hex");
  w.placeAt(a.id, 0, 2);
  w.placeAt(b.id, 11, 2);
  const p = w.addPassage({ fromId: a.id, x: 0, y: 0, side: "left", nature: "door", target: { existing: b.id } });
  assert.deepEqual([w.derivation(a, p).direction, w.derivation(b, p).direction], ["w", "e"]);
  // a new room across the join is placed in the last column
  const q = w.addPassage({ fromId: a.id, x: 0, y: 0, side: "down-left", nature: "door", target: { sibling: "South" } });
  assert.deepEqual(w.get(q.b).origin, { x: 11, y: 3 });
  assert.equal(w.derivation(w.get(q.b), q).direction, "ne");
});

test("a cylinder: nothing is painted or moved past its columns", () => {
  const { w, room } = round("cylinder", 12);
  const a = room("West");
  w.placeAt(a.id, 0, 2);
  w.paint(a.id, [{ x: -1, y: 0, c: "." }, { x: 12, y: 0, c: "." }, { x: 1, y: 0, c: "." }]);
  assert.deepEqual(a.origin, { x: 0, y: 2 });
  assert.equal(a.shape.split("\n")[0], "..");
  assert.equal(w.move(a.id, -1, 0), false);
  assert.equal(w.move(a.id, 10, 0), true);
  w.setSurface(w.root.id, "cylinder", 11);
  assert.deepEqual(w.offMap(w.root.id).map((o) => o.id), [a.id]);
});

test("the other end of a passage is found under every character of its id", () => {
  const w = new World({ format: "openworld", version: "0.16", world: { title: "x" }, objects: [
    { id: "top", type: "location" },
    { id: "a", type: "location", parent: "top", shape: ".P", legend: { P: "d" }, origin: { x: 0, y: 0 } },
    // "d" stands under R (far from a) and under Q, a list (next to a)
    { id: "b", type: "location", parent: "top", shape: "QR", legend: { R: "d", Q: ["d", "t"] }, origin: { x: 2, y: 0 } },
    { id: "t", type: "feature", parent: "b" },
    { id: "d", type: "passage", nature: "door", a: "a", b: "b" }] });
  assert.equal(w.derivation(w.get("a"), w.get("d")).direction, "e");
});

test("a sphere: only its cells are painted, up to the pole, and its map does not move", () => {
  const { w, room, pid } = round("sphere", 4);
  const sf = w.surfaceOf(pid), pole = [...Array(sf.width).keys()].find((x) => sf.cell(x, 0));
  const a = room("Ice"), b = room("Camp");
  const [x1, y1] = sf.step(pole, 0, "right");
  w.placeAt(a.id, x1, y1);
  w.paint(a.id, [{ x: pole - x1, y: -1, c: "." }]);
  assert.deepEqual(a.origin.y, 0);
  assert.ok(w.occupancy(pid).get(`${pole},0`) === a.id && w.occupancy(pid).get(`${x1},${y1}`) === a.id);
  const gap = [...Array(sf.width).keys()].find((x) => !sf.cell(x, 1));
  const before = a.shape;
  w.paint(a.id, [{ x: gap - a.origin.x, y: 1 - a.origin.y, c: "." }]);
  assert.equal(a.shape, before);
  // a door at the pole: south from it, north to it
  w.paint(a.id, [{ x: pole - a.origin.x, y: -a.origin.y, c: " " }]);
  w.placeAt(b.id, pole, 0);
  const p = w.addPassage({ fromId: b.id, x: 0, y: 0, side: "right", nature: "path", target: { existing: a.id } });
  assert.equal(w.derivation(b, p).direction, "s");
  assert.ok(w.derivation(a, p).direction?.startsWith("n"));
});

test("a room is not painted over a part of a group", () => {
  const w = new World(blankWorld({ title: "Land" }));
  const g = w.addLocation({ name: "Wood", parent: w.root.id });
  g.group = true;
  const part = w.addLocation({ name: "Part", parent: g.id, kind: "hex" }), r = w.addLocation({ name: "Hill", parent: w.root.id, kind: "hex" });
  w.placeAt(part.id, 0, 0);
  w.placeAt(r.id, 1, 0);
  assert.equal(w.occupancy(w.root.id).get("0,0"), part.id);
  assert.equal(w.move(r.id, -1, 0), false);
});

test("an older world is saved in 0.19, and its encounter tables are left as they are", () => {
  assert.equal(FORMAT_VERSION, "0.19");
  const w = new World({ format: "openworld", version: "0.14", world: { title: "x" }, objects: [
    { id: "a", type: "location", name: "A" },
    { id: "t", type: "encounter-table", parent: "a", die: "d6", when: "camping", entries: [{ text: "Rain" }] }] });
  w.upgrade();
  assert.equal(w.doc.version, "0.19");
  assert.deepEqual(w.get("t"), { id: "t", type: "encounter-table", parent: "a", die: "d6", when: "camping", entries: [{ text: "Rain" }] });
});

test("travel hours: a number above 0, or empty", () => {
  assert.equal(parseTravelHours(" 4 "), 4);
  assert.equal(parseTravelHours("0,5"), 0.5);
  assert.equal(parseTravelHours(""), "");
  for (const bad of ["0", "0.0", "-1", "abc", "4h", "1e3", "0x10", "9".repeat(400)]) assert.equal(parseTravelHours(bad), null, bad);
});

test("travel chance: n in m with 1 <= n <= m, written one way", () => {
  assert.equal(parseTravelChance("1 in 6"), "1 in 6");
  assert.equal(parseTravelChance("  02  IN   06 "), "2 in 6");
  assert.equal(parseTravelChance("6 in 6"), "6 in 6");
  assert.equal(parseTravelChance(""), "");
  for (const bad of ["0 in 6", "7 in 6", "1 in 0", "1/6", "1 in 6.5", "1.5 in 6", "one in six", "1 in", "-1 in 6", `1 in ${"9".repeat(30)}`]) assert.equal(parseTravelChance(bad), null, bad);
});

test("travelFrom makes the object, or says what is wrong and writes nothing", () => {
  assert.deepEqual(travelFrom(undefined, "4", "1 in 6"), { ok: true, travel: { hours: 4, chance: "1 in 6" } });
  assert.deepEqual(travelFrom(undefined, "2", "").travel, { hours: 2 });
  // emptying the chance drops it, and keys this editor does not know stay
  assert.deepEqual(travelFrom({ hours: 4, chance: "1 in 6", x: 1 }, "4", "").travel, { hours: 4, x: 1 });
  assert.deepEqual(travelFrom({ hours: 4, x: 1 }, "8", "1 in 3").travel, { hours: 8, x: 1, chance: "1 in 3" });
  // no hours: `travel` goes whole, and a chance alone is not written
  assert.deepEqual(travelFrom({ hours: 4, chance: "1 in 6", x: 1 }, "", ""), { ok: true, travel: undefined, lost: false });
  assert.deepEqual(travelFrom(undefined, "", "1 in 6"), { ok: true, travel: undefined, lost: true });
  // bad values: nothing to write
  const bad = travelFrom({ hours: 4 }, "0", "7 in 6");
  assert.equal(bad.ok, false);
  assert.ok(bad.hours && bad.chance && !("travel" in bad && bad.travel));
  assert.equal(travelFrom(undefined, "4", "2 in 1").ok, false);
});

test("the encounter table's form has a travel field, after when", () => {
  const keys = FIELDS["encounter-table"].map((f) => f.key);
  assert.equal(FIELDS["encounter-table"][keys.indexOf("travel")].type, "travel");
  assert.ok(keys.indexOf("travel") > keys.indexOf("when"));
});

const L = (source, bright = "", dim = "", extra = {}) => ({ source, bright, dim, unit: "ft", lit: true, fixed: false, ...extra });

test("light source: only what differs from the defaults is written", () => {
  assert.deepEqual(lightFrom(undefined, L("")), { ok: true, light: undefined, errors: {} });
  assert.deepEqual(lightFrom(undefined, L("brazier")).light, { source: "brazier" });
  assert.deepEqual(lightFrom(undefined, L("torch", "20", "40")).light, { source: "torch" });
  assert.deepEqual(lightFrom(undefined, L("torch", "10", "", { lit: false, fixed: true })).light, { source: "torch", bright: 10, lit: false, fixed: true });
  assert.deepEqual(lightFrom(undefined, L("lamp", "", "", { unit: "m" })).light, { source: "lamp", unit: "m" });
  assert.deepEqual(lightFrom(undefined, L("other", "10", "10")).light, { bright: 10 });
  assert.deepEqual(lightFrom(undefined, L("other", "", "30")).light, { dim: 30 });
  // a kind taken back to its defaults loses its own reaches and flags, and the keys it does not know stay
  assert.deepEqual(lightFrom({ source: "torch", bright: 10, lit: false, x: 1 }, L("torch")).light, { source: "torch", x: 1 });
});

test("light source: 'other' needs a reach, and nothing is written until it has one", () => {
  const r = lightFrom(undefined, L("other"));
  assert.equal(r.ok, false);
  assert.equal(r.pending, true);
  assert.equal(lightFrom(undefined, L("other", "0")).ok, true);
});

test("light source: reaches are numbers of 0 or more", () => {
  for (const bad of ["-1", "abc", "5ft", "1e2"]) { const r = lightFrom(undefined, L("lamp", bad)); assert.equal(r.ok, false, bad); assert.ok(r.errors.bright, bad); }
  assert.ok(lightFrom(undefined, L("lamp", "", "x")).errors.dim);
  assert.equal(lightFrom(undefined, L("lamp", "7,5", "")).light.bright, 7.5);
});

test("light source: dim is at least bright, in one unit, once the usual reaches apply", () => {
  // a torch: usual 20 / 40 ft; 15 m is 49.2 ft
  const bad = lightFrom(undefined, L("torch", "15", "", { unit: "m" }));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.bright && !bad.errors.dim);
  assert.equal(lightFrom(undefined, L("torch", "10", "", { unit: "m" })).ok, true);
  assert.equal(lightFrom(undefined, L("torch", "50")).ok, false);
  assert.equal(lightFrom(undefined, L("candle", "", "3")).ok, false);
  assert.ok(lightFrom(undefined, L("candle", "", "3")).errors.dim);
  assert.equal(lightFrom(undefined, L("other", "30", "20")).ok, false);
  // exactly equal, with the tolerance: 12.192 m is 40 ft
  assert.equal(lightFrom(undefined, L("torch", "12.192", "", { unit: "m" })).ok, true);
  assert.deepEqual(usualReaches("torch", "m"), [6.1, 12.19]);
});

test("light source: an own light replaces the template's whole, so the first change copies it", () => {
  const tpl = { source: "lantern", fixed: true, x: 1 };
  // the form shows the template's values; only "lit" is changed
  assert.deepEqual(lightFrom(tpl, L("lantern", "", "", { fixed: true, lit: false })).light, { source: "lantern", fixed: true, x: 1, lit: false });
});

test("the forms have the light fields", () => {
  const f = (t) => FIELDS[t].find((x) => x.key === "light")?.type;
  assert.equal(f("location"), "light");
  assert.equal(f("fixture"), "lightsource");
  assert.equal(f("loot"), "lightsource");
  assert.ok(!FIELDS.location.find((x) => x.key === "conditions").hint.includes("dark"));
});

test("light source: a kind or a unit this editor does not know is kept, with its reaches", () => {
  const old = { source: "glowstone", bright: 10, dim: 20, unit: "yd" };
  // only "lit" is changed
  assert.deepEqual(lightFrom(old, { source: "glowstone", bright: "10", dim: "20", unit: "yd", lit: false, fixed: false }).light, { source: "glowstone", bright: 10, dim: 20, unit: "yd", lit: false });
  // a known unit and an unknown kind
  assert.deepEqual(lightFrom({ source: "glowstone" }, { source: "glowstone", bright: "", dim: "", unit: "ft", lit: true, fixed: false }).light, { source: "glowstone" });
  // none still removes it, and "other" drops the kind
  assert.equal(lightFrom(old, { ...L(""), unit: "yd" }).light, undefined);
  assert.deepEqual(lightFrom(old, { source: "other", bright: "10", dim: "20", unit: "yd", lit: true, fixed: false }).light, { bright: 10, dim: 20, unit: "yd" });
});

test("light source: the reason is in the message", () => {
  const r = lightFrom(undefined, L("torch", "15", "", { unit: "m" }));
  assert.deepEqual(r.errors.dim ?? r.errors.bright, ["Dim to {0} {2} is less than bright to {1} {2}.", 12.19, 15, "m"]);
});

test("travel: a template's travel is copied whole by the first change, whichever field it is", () => {
  const tpl = { hours: 4, chance: "1 in 6", x: 1 };
  // the form shows the template's values; hours changed
  assert.deepEqual(travelFrom(tpl, "8", "1 in 6").travel, { hours: 8, chance: "1 in 6", x: 1 });
  // chance changed
  assert.deepEqual(travelFrom(tpl, "4", "1 in 2").travel, { hours: 4, chance: "1 in 2", x: 1 });
});

test("light source: a known kind in a unit this editor does not know keeps its reaches", () => {
  const old = { source: "torch", bright: 20, dim: 40, unit: "yd" };
  assert.deepEqual(lightFrom(old, { source: "torch", bright: "20", dim: "40", unit: "yd", lit: false, fixed: false }).light, { source: "torch", bright: 20, dim: 40, unit: "yd", lit: false });
});

test("light source: names that are properties of every object are not kinds", () => {
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(usualReaches(name, "ft"), undefined, name);
    assert.equal(isSource(name), false, name);
    const old = { source: name, bright: 3 };
    assert.deepEqual(lightFrom(old, { source: name, bright: "3", dim: "", unit: "ft", lit: false, fixed: false }).light, { source: name, bright: 3, lit: false }, name);
  }
  assert.equal(isSource("torch"), true);
});

// ---------- several things in one cell (format 0.16) ----------

const roomWith = (version = "0.16") => {
  const w = new World({ format: "openworld", version, world: { title: "x" }, objects: [
    { id: "r", type: "location", name: "Room", shape: "...\n...\n...", },
    { id: "pit", type: "trap", name: "Pit", parent: "r" }, { id: "dart", type: "trap", name: "Darts", parent: "r" },
    { id: "chest", type: "feature", name: "Chest", parent: "r" }] });
  return w;
};

test("a second thing on a cell is added to it, as a list", () => {
  const w = roomWith();
  w.place("r", "pit", 1, 1);
  w.place("r", "dart", 1, 1);
  const r = w.get("r"), g = S.glyphFor(r.legend, "pit");
  assert.deepEqual(r.legend[g], ["pit", "dart"]);
  assert.equal(S.glyphFor(r.legend, "dart"), g);
  assert.equal(Object.keys(r.legend).length, 1);
  assert.deepEqual(w.cellInfo(r, g).ids, ["pit", "dart"]);
  assert.deepEqual(w.placements("dart")[0].cells, [[1, 1]]);
});

test("a thing put on one cell of a character that fills several gets a character of its own for that cell", () => {
  const w = roomWith();
  for (const x of [0, 1, 2]) w.place("r", "pit", x, 0);
  w.place("r", "dart", 1, 0);
  const r = w.get("r"), gp = r.shape.split("\n")[0][0];
  assert.equal(r.legend[gp], "pit");
  const mid = r.shape.split("\n")[0][1];
  assert.notEqual(mid, gp);
  assert.deepEqual(r.legend[mid], ["pit", "dart"]);
  assert.deepEqual(S.glyphsFor(r.legend, "pit").sort(), [gp, mid].sort());
  assert.deepEqual(w.placements("pit")[0].cells.length, 3);
  assert.deepEqual(w.placements("dart")[0].cells, [[1, 0]]);
  assert.equal(w.get("r").shape.split("\n")[0][2], gp);
});

test("a thing already on the plan can join another cell's things", () => {
  const w = roomWith();
  w.place("r", "pit", 0, 0);
  w.place("r", "chest", 1, 1);
  w.place("r", "pit", 1, 1);
  const r = w.get("r");
  assert.equal(r.legend[r.shape.split("\n")[1][1]].join(), "chest,pit");
  assert.equal(w.placements("pit")[0].cells.length, 2);
});

test("removing the door from a shared cell gives back the pit's own character; taking the pit off removes it from every key", () => {
  const w = roomWith();
  for (const x of [0, 1, 2]) w.place("r", "pit", x, 0);
  w.place("r", "dart", 1, 0);
  const r = w.get("r"), gp = r.shape.split("\n")[0][0];
  w.unplace("r", "dart");
  assert.equal(r.shape.split("\n")[0], gp.repeat(3));
  assert.deepEqual(r.legend, { [gp]: "pit" });
  w.place("r", "dart", 1, 0);
  w.unplace("r", "pit");
  assert.equal(w.placements("pit").length, 0);
  assert.deepEqual(Object.values(r.legend), ["dart"]);
  assert.equal(r.shape.split("\n")[0], "." + S.glyphFor(r.legend, "dart") + ".");
});

test("a legend with an id under a plain key and a list is read and written back unchanged", () => {
  const doc = { format: "openworld", version: "0.16", world: { title: "x" }, objects: [
    { id: "r", type: "location", shape: "PXP", legend: { P: "a", X: ["a", "b"] } },
    { id: "a", type: "trap", parent: "r" }, { id: "b", type: "feature", parent: "r" }] };
  const before = JSON.stringify(doc);
  const w = new World(JSON.parse(before));
  w.writeGrid(w.get("r"), w.grid(w.get("r")));
  assert.equal(JSON.stringify(w.doc), before);
  assert.equal(w.placements("a")[0].cells.length, 3);
});

test("taking one thing off a shared cell keeps the other; a list of one is a plain id", () => {
  const w = roomWith();
  w.place("r", "pit", 1, 1);
  w.place("r", "dart", 1, 1);
  w.place("r", "chest", 1, 1);
  const r = w.get("r");
  w.unplace("r", "pit");
  assert.deepEqual(r.legend[S.glyphFor(r.legend, "dart")], ["dart", "chest"]);
  w.unplace("r", "dart");
  assert.equal(r.legend[S.glyphFor(r.legend, "chest")], "chest");
  w.unplace("r", "chest");
  assert.equal(r.legend, undefined);
  assert.equal(r.shape, "...\n...\n...");
});

test("deleting a thing of a shared cell leaves the others", () => {
  const w = roomWith();
  w.place("r", "pit", 1, 1);
  w.place("r", "dart", 1, 1);
  w.remove("pit");
  const r = w.get("r");
  assert.equal(r.legend[S.glyphFor(r.legend, "dart")], "dart");
});

test("a door added to the cell of a trap shares it; the world is written in 0.16", () => {
  const w = roomWith("0.15");
  w.place("r", "pit", 0, 0);
  const p = w.addPassage({ fromId: "r", x: 0, y: 0, side: "up", nature: "door", target: { sibling: "Hall" } });
  const r = w.get("r"), g = S.glyphFor(r.legend, p.id);
  assert.deepEqual(r.legend[g], ["pit", p.id]);
  assert.equal(w.doc.version, "0.16");
  assert.equal(w.cellInfo(r, g).kind, "thing");
});

test("a list in a legend is read and written back unchanged, and opening does not alter it", () => {
  const doc = { format: "openworld", version: "0.16", world: { title: "x" }, objects: [
    { id: "r", type: "location", shape: "..X", legend: { X: ["a", "b"] } },
    { id: "a", type: "trap", parent: "r" }, { id: "b", type: "feature", parent: "r" }] };
  const before = JSON.stringify(doc);
  const w = new World(JSON.parse(before));
  w.upgrade();
  w.writeGrid(w.get("r"), w.grid(w.get("r")));
  // nothing changes but the version
  assert.equal(JSON.stringify(w.doc), before.replace('"version":"0.16"', '"version":"0.19"'));
  assert.deepEqual(w.placements("b")[0].cells, [[2, 0]]);
});

test("without lists, things are placed and removed as before", () => {
  const w = roomWith("0.15");
  w.place("r", "pit", 1, 1);
  w.place("r", "dart", 2, 2);
  const r = w.get("r");
  assert.equal(r.legend[S.glyphFor(r.legend, "pit")], "pit");
  assert.equal(r.legend[S.glyphFor(r.legend, "dart")], "dart");
  w.unplace("r", "pit");
  assert.deepEqual(Object.values(r.legend), ["dart"]);
  assert.equal(w.doc.version, "0.15");
});

test("two doors in the corner of a room share its cell, each on its own side", () => {
  const w = new World(blankWorld({ title: "Flat" }));
  const a = w.addLocation({ name: "Lobby", parent: w.root.id, kind: "square" });
  w.placeAt(a.id, 1, 1);
  w.paint(a.id, [{ x: 1, y: 0, c: "." }, { x: 0, y: 1, c: "." }, { x: 1, y: 1, c: "." }]);
  const n = w.addPassage({ fromId: a.id, x: 0, y: 0, side: "up", nature: "door", target: { sibling: "North" } });
  const e = w.addPassage({ fromId: a.id, x: 0, y: 0, side: "left", nature: "door", target: { sibling: "West" } });
  const lobby = w.get(a.id), g = S.glyphFor(lobby.legend, n.id);
  assert.deepEqual(lobby.legend[g], [n.id, e.id]);
  assert.equal(w.derivation(lobby, n).direction, "n");
  assert.equal(w.derivation(lobby, e).direction, "w");
  assert.equal(w.doc.version, FORMAT_VERSION);
});

// ---------- the play layer (format 0.17) ----------

const gameDoc = (extra = {}) => ({ format: "openworld", version: "0.19", world: { title: "Copy", game: { of: { title: "Orig", version: "0.19", sha256: "ab" }, applied: 3 }, ...extra }, objects: [
  { id: "root", type: "location", name: "Root" },
  { id: "hall", type: "location", name: "Hall", parent: "root" },
  { id: "gob", type: "mob", name: "Goblins", parent: "hall", creatures: [{ name: "Goblin", count: 2 }], alive: false, conscious: false, attitude: "wary", captured: true, ext: { x: 1 } },
  { id: "gold", type: "loot", parent: "gob", taken: true, coins: { gp: 5 } },
  { id: "fled", type: "mob", name: "Fled", creatures: [{ name: "Goblin" }] },
  { id: "tpl", type: "npc", template: true, name: "Template" },
  { id: "seq", type: "encounter-table", parent: "hall", mode: "sequence", entries: [{ text: "a" }, { text: "b" }], used: [1] },
  { id: "ev", type: "event", parent: "hall", trigger: "x", repeat: "once", happened: true }] });

test("the editor writes 0.19 and an older world is upgraded without any other change", () => {
  assert.equal(FORMAT_VERSION, "0.19");
  const doc = { format: "openworld", version: "0.16", world: { title: "x" }, objects: [{ id: "a", type: "location" }, { id: "m", type: "mob", parent: "a", creatures: [{ name: "Rat" }] }] };
  const before = structuredClone(doc.objects);
  const w = new World(doc);
  const notes = w.upgrade();
  assert.equal(doc.version, "0.19");
  assert.deepEqual(doc.objects, before);
  assert.equal(notes.length, 1);
  assert.deepEqual(new World(gameDoc()).upgrade(), []);
});

test("the new state attributes are read and written back as they are", () => {
  const text = JSON.stringify(gameDoc(), null, 2) + "\n";
  const { doc, indent, newline } = readWorld(text);
  const w = new World(doc);
  assert.equal(JSON.stringify(w.doc, null, indent) + (newline ? "\n" : ""), text);
  assert.equal(w.get("gob").alive, false);
  assert.equal(w.get("gob").conscious, false);
  assert.equal(w.get("gob").attitude, "wary");
  assert.equal(w.get("gold").taken, true);
  assert.deepEqual(w.get("seq").used, [1]);
  assert.equal(w.get("ev").happened, true);
});

test("a game's copy: told by `game`, creatures without a parent are listed, templates are not", () => {
  const w = new World(gameDoc());
  assert.equal(w.isGame, true);
  assert.deepEqual(w.atLarge().map((o) => o.id), ["fled"]);
  assert.equal(w.root.id, "root");
  assert.equal(new World(blankWorld({ title: "x" })).isGame, false);
});

test("a creature without a place is given one in a world as prepared, never in a game's copy", () => {
  const copy = new World(gameDoc());
  assert.equal(copy.givePlace("fled", "hall"), false, "a game's copy is written only by its log");
  assert.equal(copy.get("fled").parent, undefined);
  assert.equal(copy.loseTrack, undefined, "no way to take a creature off its place");
  assert.equal(copy.asPrepared(), true);
  assert.equal(copy.isGame, false);
  assert.equal(copy.givePlace("fled", "tpl"), false, "not a template");
  assert.equal(copy.givePlace("gob", "hall"), false, "it has a place already");
  assert.equal(copy.givePlace("fled", "hall"), true);
  assert.equal(copy.get("fled").parent, "hall");
  assert.deepEqual(copy.atLarge(), []);
  assert.ok(copy.children("hall").some((o) => o.id === "fled"));
});

test("a world as prepared made from a game's copy: `game` goes, the rest stays", () => {
  const doc = gameDoc({ day: { dawn: "07:00" } });
  const w = new World(doc);
  assert.equal(w.asPrepared(), true);
  assert.equal(w.doc.world.game, undefined);
  assert.equal(w.doc.world.title, "Copy");
  assert.deepEqual(w.doc.world.day, { dawn: "07:00" });
  assert.equal(w.get("gob").alive, false, "how things stand stays");
  assert.equal(w.asPrepared(), false, "it is not a copy any more");
});

test("raising the version of an old world pins what its version meant", () => {
  const old = (version, objects) => ({ format: "openworld", version, world: { title: "x" }, objects: [{ id: "r", type: "location" }, ...objects] });
  const w = new World(old("0.3", [{ id: "yard", type: "location", parent: "r", bounded: false }, { id: "d", type: "passage", a: "r", b: "yard", nature: "door" }]));
  const notes = w.upgrade();
  assert.equal(w.get("yard").bounded, true, "before 0.10 bounded: false was ignored");
  assert.equal(w.get("d").closure, "open", "doors were open before 0.4");
  assert.equal(notes.length, 3);
  const recent = new World(old("0.12", [{ id: "yard", type: "location", parent: "r", bounded: false }]));
  recent.upgrade();
  assert.equal(recent.get("yard").bounded, false, "from 0.10 it means what it says");
});

test("a 0.17 world is raised to 0.19 with nothing pinned or changed", () => {
  const doc = { format: "openworld", version: "0.17", world: { title: "x", game: { of: { title: "x", version: "0.17", sha256: "ab" }, applied: 1 } }, objects: [
    { id: "a", type: "location", bounded: false }, { id: "m", type: "mob", parent: "a", creatures: [{ name: "Rat" }], alive: false },
    { id: "d", type: "passage", a: "a", b: "a", nature: "door" }] };
  const before = structuredClone(doc.objects);
  const notes = new World(doc).upgrade();
  assert.equal(doc.version, "0.19");
  assert.deepEqual(doc.objects, before);
  assert.equal(notes.length, 1);
});

test("the fields of the new attributes", () => {
  const keys = (type) => FIELDS[type].map((f) => f.key);
  for (const k of ["alive", "conscious", "captured", "attitude"]) { assert.ok(keys("mob").includes(k), `mob ${k}`); assert.ok(keys("npc").includes(k), `npc ${k}`); }
  assert.ok(keys("loot").includes("taken"));
  assert.ok(keys("event").includes("happened"));
  assert.ok(keys("encounter-table").includes("used"));
  assert.deepEqual(ATTITUDES.slice(1), ["hostile", "wary", "neutral", "friendly", "allied"]);
  const when = (type, key) => FIELDS[type].find((f) => f.key === key).when;
  assert.equal(when("event", "happened")((k) => ({ repeat: "once" })[k]), true);
  assert.equal(when("event", "happened")(() => undefined), true);
  assert.equal(when("event", "happened")((k) => ({ repeat: "each" })[k]), false);
  assert.equal(when("encounter-table", "used")((k) => ({ mode: "sequence" })[k]), true);
  assert.equal(when("encounter-table", "used")(() => undefined), false);
});

test("used: entries switched on and off, sorted, without repeats", () => {
  assert.deepEqual(usedWith(undefined, 2, true), [2]);
  assert.deepEqual(usedWith([2], 0, true), [0, 2]);
  assert.deepEqual(usedWith([0, 2], 2, true), [0, 2]);
  assert.deepEqual(usedWith([0, 2], 0, false), [2]);
  assert.equal(usedWith([2], 2, false), undefined);
});

test("the day of the world: times, dawn before dusk, defaults when empty", () => {
  assert.deepEqual(dayFrom(undefined, "", ""), { ok: true, day: undefined });
  assert.deepEqual(dayFrom(undefined, "05:30", "").day, { dawn: "05:30" });
  assert.deepEqual(dayFrom(undefined, "", "21:30").day, { dusk: "21:30" });
  assert.deepEqual(dayFrom({ dawn: "05:30", dusk: "20:00", x: 1 }, "", "").day, { x: 1 }, "keys it does not know are kept");
  assert.equal(dayFrom({ dawn: "05:30" }, "", "").day, undefined, "emptied: day goes whole");
  assert.equal(dayFrom(undefined, "6:00", "").ok, false);
  assert.ok(dayFrom(undefined, "", "24:00").dusk, "the field is named");
  assert.equal(dayFrom(undefined, "19:00", "").ok, false, "a dawn after the default dusk");
  assert.equal(dayFrom(undefined, "", "05:00").ok, false, "a dusk before the default dawn");
  assert.equal(dayFrom(undefined, "08:00", "08:00").ok, false);
  assert.equal(dayFrom(undefined, "00:00", "23:59").ok, true);
});

// ---------- 0.19: rules in the world ----------

const cryptText = () => fs.readFileSync(new URL("./fixtures/crypt.owf", import.meta.url), "utf8");
const save = ({ doc, indent, newline }) => JSON.stringify(doc, null, indent) + (newline ? "\n" : "");

test("the crypt (0.19) is opened and saved back unchanged", () => {
  const text = cryptText(), r = readWorld(text);
  const w = new World(r.doc);
  assert.deepEqual(w.upgrade(), [], "it is already in the version the editor writes");
  assert.equal(save(r), text);
});

test("changing something unrelated in the crypt keeps every new field exactly", () => {
  const before = readWorld(cryptText()).doc, r = readWorld(cryptText());
  const w = new World(r.doc);
  w.get("hall").name = "The hall of bones, renamed";
  w.get("hall").description = "Changed.";
  w.add({ id: "extra", type: "loot", parent: "hall", items: [{ name: "Coin" }] });
  const after = JSON.parse(save(r));
  const strip = (doc) => doc.objects.map((o) => { const c = structuredClone(o); if (c.id === "hall") { delete c.name; delete c.description; } return c; });
  assert.deepEqual(strip(after).filter((o) => o.id !== "extra"), strip(before));
  assert.equal(after.version, "0.19");
  const fields = new Set(["on", "variants", "actions", "knows", "may", "when", "if", "check", "then", "fail", "ext"]);
  const found = new Set(before.objects.flatMap((o) => Object.keys(o).filter((k) => fields.has(k))));
  for (const k of ["on", "variants"]) assert.ok(found.has(k), `the crypt uses ${k}`);
  for (const o of before.objects) for (const k of fields) if (k in o) assert.deepEqual(w.get(o.id)[k], o[k]);
});

test("an older world is saved in 0.19 and the 0.19 fields of a world are not touched by upgrading", () => {
  assert.equal(FORMAT_VERSION, "0.19");
  const doc = { format: "openworld", version: "0.18", world: { title: "x" }, objects: [
    { id: "a", type: "location", light: { night: "dim", ext: { x: 1 } } },
    { id: "n", type: "npc", parent: "a", name: "Old man", knows: [{ clue: "a" }], may: [{ do: "open", target: "a" }], ext: { dnd5e: { cr: 1 } } }] };
  const before = structuredClone(doc.objects);
  new World(doc).upgrade();
  assert.equal(doc.version, "0.19");
  assert.deepEqual(doc.objects, before);
});

test("light: a plain value becomes its two halves, and halves are set, emptied and kept", () => {
  assert.deepEqual(lightSplit("dim"), { day: "dim", night: "dim" });
  assert.deepEqual(lightSplit("daylight"), { day: "bright", night: "dark" });
  assert.deepEqual(lightSplit(undefined), { day: "bright", night: "dark" });
  assert.deepEqual(lightSplit({ night: "dim" }), { night: "dim" });
  assert.ok(isHalves({ day: "bright" }) && !isHalves("dim") && !isHalves(undefined) && !isHalves(["dim"]));
  assert.deepEqual(lightHalfWith({ day: "bright", night: "dark", x: 1 }, "night", "dim"), { day: "bright", night: "dim", x: 1 });
  assert.deepEqual(lightHalfWith({ day: "bright", night: "dark" }, "day", ""), { night: "dark" });
  assert.equal(lightHalfWith({ day: "bright" }, "day", ""), undefined, "both halves emptied: no light, never {}");
  const o = { light: { night: "dim" } };
  new World({ format: "openworld", version: "0.19", world: { title: "x" }, objects: [o] });
  o.light = lightHalfWith(o.light, "night", "");
  assert.equal(o.light, undefined);
});

test("a light object is written as it was read, and a plain value still works", () => {
  const doc = { format: "openworld", version: "0.19", world: { title: "x" }, objects: [
    { id: "a", type: "location", light: "daylight" }, { id: "b", type: "location", parent: "a", light: { night: "dim" } }] };
  const w = new World(doc);
  assert.equal(w.value(w.get("a"), "light"), "daylight");
  assert.deepEqual(w.value(w.get("b"), "light"), { night: "dim" });
  assert.equal(JSON.stringify(doc.objects[1].light), '{"night":"dim"}');
});

test("what an object has of the 0.19 structure is told, with its counts", () => {
  assert.deepEqual(ruleNotes({ id: "x", name: "y" }), []);
  const hall = readWorld(cryptText()).doc.objects.find((o) => o.id === "hall");
  assert.deepEqual(ruleNotes(hall), [{ key: "on", n: Object.keys(hall.on).length }, { key: "variants", n: 2 }]);
  assert.deepEqual(ruleNotes({ actions: [{}, {}], knows: [{}], may: [] }), [{ key: "actions", n: 2 }, { key: "knows", n: 1 }, { key: "may", n: 0 }]);
});

test("structure notes: trigger keys only on events and traps, conditions where a check is a field, and the event's trigger", () => {
  assert.deepEqual(ruleNotes({ type: "encounter-table", when: "camping" }), []);
  assert.deepEqual(ruleNotes({ type: "event", when: { night: true }, then: [{}] }), [{ key: "when", n: null }, { key: "then", n: 1 }]);
  assert.deepEqual(ruleNotes({ type: "trap", detect: { skill: "Perception", dc: 15 }, disarm: { has: "key" }, save: "text" }), [{ key: "disarm", n: null }]);
  assert.deepEqual(ruleNotes({ type: "trap", check: { can_see: true } }), [{ key: "check", n: null }]);
  assert.equal(isCondition({ can_see: true }), true);
  assert.equal(isCondition({ skill: "Stealth" }), false);
  assert.equal(isCondition("Perception 15"), false);
  const need = FIELDS.event.find((f) => f.key === "trigger").required;
  assert.equal(need(() => undefined), true);
  assert.equal(need((k) => ({ when: { night: true } })[k]), false);
  assert.equal(need((k) => ({ from: "tpl" })[k]), false);
});

test("a note of core's upgrade is said in the editor's words and translated", () => {
  const doc = { format: "openworld", version: "0.10", world: { title: "x" }, objects: [
    { id: "r", type: "location", name: "Root" }, { id: "w", type: "location", parent: "r", name: "Lake", ground: "deep-water" }] };
  const notes = new World(doc).upgrade();
  const swim = notes.find((n) => n[0] === UPGRADE_SENTENCES["ground-swim"]);
  assert.deepEqual(swim, [UPGRADE_SENTENCES["ground-swim"], 1]);
  assert.match(LOCALES.fr[swim[0]], /nager/);
  assert.equal(notes[0][0], UPGRADE_SENTENCES.version, "the version note comes first");
});

test("every code of core's upgrade has a sentence, and a French one", () => {
  // the notes a small old world raises are core's text when their sentence is filled in
  const old = { format: "openworld", version: "0.1", world: { title: "x" }, objects: [{ id: "r", type: "location", name: "Root" }] };
  const { notes } = coreUpgrade(old);
  assert.equal(notes[0].code, "version");
  for (const code of Object.keys(UPGRADE_SENTENCES)) assert.ok(LOCALES.fr[UPGRADE_SENTENCES[code]], `${code} is translated`);
  for (const n of notes) {
    const filled = UPGRADE_SENTENCES[n.code].replace(/\{(\d+)\}/g, (_, i) => n.args[i]);
    assert.equal(filled, n.text);
  }
});

test("a world that is current says nothing when it is upgraded", () => {
  const w = new World(blankWorld());
  assert.deepEqual(w.upgrade(), []);
});
