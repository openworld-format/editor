// OpenWorld Editor: the world being edited, and every change made to it.
// No DOM here. The world is the .owf document itself, changed in place: what the editor does
// not know (clues, `ext`, attributes of later versions) stays as it was read.
import "openworld-core/shape";
import { readWorld as coreReadWorld, surface, layOn, BUILTIN_KINDS, MOVES } from "openworld-core";
export { BUILTIN_KINDS, MOVES };

const S = globalThis.DMShape;
export const FORMAT_VERSION = "0.18";
export const COMPASS8 = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
export const OPPOSITE = { n: "s", ne: "sw", e: "w", se: "nw", s: "n", sw: "ne", w: "e", nw: "se", up: "down", down: "up", in: "out", out: "in" };
// the contained objects the editor creates (clues are not edited yet)
export const THINGS = ["mob", "loot", "trap", "npc", "fixture", "document", "event", "encounter-table", "service"];
export const NATURES = ["door", "opening", "gate", "stairs", "ladder", "trapdoor", "dumbwaiter", "lift", "shaft", "tunnel", "corridor", "street", "road", "path", "bridge", "window", "portal"];
export const FLOOR_NATURES = new Set(["stairs", "ladder", "trapdoor", "dumbwaiter", "lift", "shaft"]);
export const TERRAIN = ["difficult", "shallow-water", "deep-water"];
const TERRAIN_GLYPH = { difficult: ":", "shallow-water": "~", "deep-water": "=" };
const RESERVED = new Set([".", "#", "_", ">", " ", "\t", "\r", "\n"]);
const GLYPHS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!$%&*+=?@^~:;"];
const mod = (n, m) => ((n % m) + m) % m;
const HEX_STEP = {
  plain: { "up-right": [0, -1], right: [1, 0], "down-right": [0, 1], "down-left": [-1, 1], left: [-1, 0], "up-left": [-1, -1] },
  shifted: { "up-right": [1, -1], right: [1, 0], "down-right": [1, 1], "down-left": [0, 1], left: [-1, 0], "up-left": [0, -1] },
};
const older = (a, b) => {
  const [x, y] = String(a).split(".").map(Number), [u, v] = String(b).split(".").map(Number);
  return x < u || (x === u && y < v);
};

/** an id from a name (SPEC §4.1): lowercase, no accents, hyphens */
export function slug(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); // runs are already one hyphen
}

/** a new, empty world */
export function blankWorld({ title = "New world", size = 5, unit = "ft" } = {}) {
  return {
    format: "openworld",
    version: FORMAT_VERSION,
    world: { title, grid: { size, unit } },
    objects: [{ id: slug(title) || "world", type: "location", name: title }],
  };
}

/** reads a world's text; remembers its indentation so a saved file differs only where it was edited */
export function readWorld(text) {
  const doc = JSON.parse(text);
  if (!doc || doc.format !== "openworld" || !Array.isArray(doc.objects)) throw new Error("This file is not a valid OpenWorld Format file.");
  // origins go into the drawing as they are: anything but two whole numbers is not a world
  if (doc.objects.some((o) => o?.origin && !(Number.isInteger(o.origin.x) && Number.isInteger(o.origin.y)))) throw new Error("This file is not a valid OpenWorld Format file.");
  const indent = (String(text).match(/^\{\s*\n([ \t]+)"/) || [])[1] ?? (String(text).includes("\n") ? 2 : 0);
  return { doc, indent, newline: /\n$/.test(text) };
}

export class World {
  constructor(doc, { kinds } = {}) {
    this.doc = doc;
    this.retired = new Set(); // ids deleted in this session: never given again (SPEC §4.1)
    this.kinds = new Map(kinds || []); // square or hex, for places that have no cell yet
    this.positions = new Map(); // where a room was, when its last cell is erased
    this.reindex();
  }

  // ---------- reading ----------

  reindex() {
    this.byId = new Map();
    this.kids = new Map();
    this.ends = new Map();
    for (const o of this.doc.objects) if (o && o.id) this.byId.set(o.id, o);
    for (const o of this.doc.objects) {
      if (!o || !o.id) continue;
      if (o.parent) (this.kids.get(o.parent) || this.kids.set(o.parent, []).get(o.parent)).push(o);
      if (o.type === "passage") for (const e of [o.a, o.b]) if (e) (this.ends.get(e) || this.ends.set(e, []).get(e)).push(o);
    }
  }
  get(id) { return this.byId.get(id); }
  get info() { return this.doc.world || (this.doc.world = {}); }
  get root() { return this.doc.objects.find((o) => o.type === "location" && !o.parent && !o.template); }
  children(id) { return this.kids.get(id) || []; }
  rooms(id) { return this.children(id).filter((o) => o.type === "location" && !o.template); }
  /** whether this is a game's copy (SPEC §5.3, from 0.17): it says how things are now, and a creature may have no parent */
  get isGame() { const g = this.doc.world?.game; return !!g && typeof g === "object" && !Array.isArray(g); }
  /** the mobs and npcs with no `parent`, whose whereabouts are unknown (SPEC §5.3); not templates */
  atLarge() { return this.doc.objects.filter((o) => (o.type === "mob" || o.type === "npc") && !o.parent && !o.template); }
  /** a group (§7.7, from 0.12): a place drawn on its parent's map through its parts */
  isGroup(o) { o = typeof o === "string" ? this.get(o) : o; return !!o && o.type === "location" && o.group === true; }
  /** the place whose map `id` is drawn on: its parent, through groups */
  mapOf(id) { let p = this.get(this.get(id)?.parent); for (let n = 0; this.isGroup(p) && n < 100; n++) p = this.get(p.parent); return p?.id ?? null; }
  /** the rooms drawn inside `id`: its own, and the parts of its groups in its frame */
  placed(id, depth = 0) { return depth > 40 ? [] : this.rooms(id).flatMap((o) => (this.isGroup(o) ? this.placed(o.id, depth + 1) : [o])); }
  passagesOf(id) { return this.ends.get(id) || []; }
  templateOf(o) { return o?.from ? this.get(o.from) : null; }
  /** the attribute as the viewer reads it: the object's own, else its template's */
  value(o, key) { return o?.[key] !== undefined ? o[key] : this.templateOf(o)?.[key]; }
  ancestors(id) {
    const out = [];
    for (let o = this.get(id), n = 0; o && n < 100; o = this.get(o.parent), n++) out.unshift(o);
    return out;
  }
  /** the location an object sits in, through its parents */
  placeOf(id) {
    for (let o = this.get(id), n = 0; o && n < 100; o = this.get(o.parent), n++) if (o.type === "location") return o;
    return null;
  }
  inherited(loc, key) {
    for (let o = loc, n = 0; o && n < 100; o = this.get(o.parent), n++) if (o[key]) return o[key];
    return this.info[key] || null;
  }
  up(loc) { return this.inherited(loc, "orientation")?.up || "n"; }
  nameOf(o) {
    if (!o) return "";
    const n = this.value(o, "name");
    if (n) return n;
    if (o.type === "passage") return `${this.nameOf(this.get(o.a))} ↔ ${this.nameOf(this.get(o.b))}`;
    // an unnamed part goes by its group's name (§13.9, from 0.12)
    if (o.type === "location" && this.isGroup(o.parent)) return `${this.nameOf(this.get(o.parent))} · ${o.id}`;
    const c = this.value(o, "creatures")?.[0]?.name || this.value(o, "items")?.[0]?.name || this.value(o, "form");
    return c || o.id;
  }
  newId(name, fallback = "thing") {
    const base = slug(name) || fallback;
    let id = base;
    for (let n = 2; this.byId.has(id) || this.retired.has(id); n++) id = `${base}-${n}`;
    return id;
  }

  // ---------- maps that join up with themselves (SPEC §8.10, from 0.14) ----------
  // they are edited unfolded, as they are written; only what lies across a side changes

  /** what the map inside `id` is: a cylinder or a sphere (openworld-core), or null for a flat one */
  surfaceOf(id) { return surface(this.get(id)?.surface); }
  /** the same for the map a place is drawn on: its parent's, or its own for a plan without origin */
  surfaceOn(loc) { return this.surfaceOf(loc.origin ? this.mapOf(loc.id) : loc.id); }
  /** whether the map inside `id` has a cell at (x, y), as it is drawn unfolded */
  onMap(id, x, y) { const sf = this.surfaceOf(id); return !sf || (x >= 0 && x < sf.width && !!sf.cell(x, y)); }
  /** a place's plan as openworld-core reads it, laid on its map when that one joins up with itself */
  laid(loc) {
    const sh = S.parse(loc.shape), sf = this.surfaceOn(loc);
    return sf && sh.hex ? layOn(sh, loc.origin || { x: 0, y: 0 }, sf) : sh;
  }
  /** the compass direction of a side of a cell of `loc`: on a sphere it depends on the cell */
  compass(loc, x, y, dir) {
    const sf = this.surfaceOn(loc), c = sf?.cell((loc.origin?.x || 0) + x, (loc.origin?.y || 0) + y);
    if (!c) return S.toCompass(dir, this.up(loc));
    if (sf.form === "sphere" && (c[1] === 0 || c[1] === sf.height - 1)) return c[1] === 0 ? "s" : "n";
    return S.toCompass(sf.side(...c, dir), this.up(loc));
  }
  /** where the plan of `L` shows its end of a passage (SPEC §9.3): { gridDir, direction, reason } */
  derivation(L, p) {
    const sh = this.laid(L), O = this.get(p.a === L.id ? p.b : p.a), og = O?.shape ? S.glyphsFor(O.legend, p.id) : [];
    const across = L.origin && O?.origin && this.mapOf(O.id) === this.mapOf(L.id) && og.length ? S.acrossFn(sh, L.origin, this.laid(O), O.origin, og) : null;
    const d = S.derive(sh, L.legend, p.id, this.up(L), across);
    return d.gridDir && sh.surface ? { ...d, direction: this.compass(L, ...S.cellsOfId(sh, L.legend, p.id)[0], d.gridDir) } : d;
  }
  /** the places drawn on the map inside `id` that have a cell it does not have */
  offMap(id) {
    if (!this.surfaceOf(id)) return [];
    return this.placed(id).filter((c) => c.origin && (c.shape ? this.grid(c).rows.some((r, y) => r.some((g, x) => g !== " " && !this.onMap(id, c.origin.x + x, c.origin.y + y))) : !this.onMap(id, c.origin.x, c.origin.y)));
  }
  /** makes the map inside `id` flat (no form), a cylinder or a sphere; `size`: its width, or its divisions */
  setSurface(id, form, size) {
    const loc = this.get(id);
    if (!form) { delete loc.surface; return; }
    const spec = form === "sphere" ? { form, divisions: size ?? 8 } : { form, width: size ?? Math.max(40, this.reach(id)) };
    if (!surface(spec)) return;
    loc.surface = spec;
    // the north pole is at the top of a sphere
    if (form === "sphere" && this.up(loc) !== "n") loc.orientation = { up: "n" };
  }
  /** the columns the map inside `id` takes */
  reach(id) {
    const cells = [...(this.get(id)?.shape ? [{ origin: { x: 0 }, rows: this.grid(this.get(id)).rows }] : []), ...this.placed(id).filter((c) => c.origin).map((c) => ({ origin: c.origin, rows: c.shape ? this.grid(c).rows : [["."]] }))];
    return Math.max(0, ...cells.flatMap((c) => c.rows.map((r) => c.origin.x + r.length)));
  }

  /** "hex" or "square": its own plan, else the level it is on, else the places around it */
  kindOf(loc, seen = new Set()) {
    if (!loc || seen.has(loc.id)) return "square";
    seen.add(loc.id);
    if (loc.shape) return S.parse(loc.shape).hex ? "hex" : "square";
    if (this.surfaceOf(this.mapOf(loc.id))) return "hex";
    if (this.kinds.has(loc.id)) return this.kinds.get(loc.id);
    const parent = this.get(loc.parent);
    for (const sib of this.mapOf(loc.id) ? this.placed(this.mapOf(loc.id)) : []) if (sib.shape && sib.origin) return S.parse(sib.shape).hex ? "hex" : "square";
    if (parent?.shape) return S.parse(parent.shape).hex ? "hex" : "square";
    for (const c of this.rooms(loc.id)) if (c.shape) return S.parse(c.shape).hex ? "hex" : "square";
    return parent ? this.kindOf(parent, seen) : "square";
  }
  /** the kind of grid of the level inside `id`: its own plan, its rooms' */
  levelKind(id) {
    const P = this.get(id);
    if (this.surfaceOf(id)) return "hex";
    if (P?.shape) return this.kindOf(P);
    const placed = this.placed(id).find((c) => c.shape && c.origin);
    return placed ? this.kindOf(placed) : this.kinds.get(`level:${id}`) || this.kindOf(P);
  }

  // ---------- plans as grids ----------

  /** an editable copy of a location's plan: rows of characters, with the hex row parity */
  grid(loc) {
    const sh = S.parse(loc.shape || "");
    const hex = loc.shape ? sh.hex : this.kindOf(loc) === "hex";
    let phase = 0; // row y is shifted when (y + phase) is odd
    if (hex && loc.origin) phase = mod(loc.origin.y, 2);
    else if (hex && loc.shape) {
      const y0 = Math.max(0, sh.rows.findIndex((r) => /\S/.test(r)));
      phase = mod((sh.marked[y0] ? 1 : 0) - y0, 2);
    }
    return { hex, phase, rows: sh.rows.map((r) => [...r]) };
  }
  static at(g, x, y) { return y < 0 || x < 0 ? " " : g.rows[y]?.[x] ?? " "; }
  static shifted(g, y) { return g.hex && mod(y + g.phase, 2) === 1; }
  /** the cell across side `dir` of (x, y) */
  static step(hex, shifted, x, y, dir) {
    const [dx, dy] = hex ? HEX_STEP[shifted ? "shifted" : "plain"][dir] : S.STEP[dir];
    return [x + dx, y + dy];
  }

  /** writes the grid back as the location's shape, and keeps its legend and terrain to what is drawn */
  writeGrid(loc, g) {
    let rows = g.rows.map((r) => r.join("").trimEnd());
    while (rows.length && !rows[rows.length - 1]) rows.pop();
    if (!rows.length) {
      if (loc.origin) this.positions.set(loc.id, loc.origin);
      this.kinds.set(loc.id, g.hex ? "hex" : "square");
      for (const k of ["shape", "legend", "terrain", "origin"]) delete loc[k];
      return;
    }
    // empty rows above and columns on the left are taken away; the rooms placed inside stay where they are
    const placed = this.placed(loc.id).filter((c) => c.origin);
    let top = rows.findIndex((r) => r.length);
    let left = Math.min(...rows.filter((r) => r).map((r) => r.match(/^ */)[0].length));
    if (placed.length) {
      top = Math.min(top, ...placed.map((c) => c.origin.y));
      left = Math.min(left, ...placed.map((c) => c.origin.x));
    }
    if (g.hex) top -= mod(top, 2);
    // the plan of a cylinder or a sphere starts at its cell (0, 0)
    if (loc.surface) top = left = 0;
    if (top > 0 || left > 0) {
      rows = rows.slice(top).map((r) => r.slice(left));
      this.shiftFrame(loc, -left, -top);
    }
    const out = rows.map((r, y) => (g.hex && mod(y + g.phase, 2) === 1 ? S.SHIFT : "") + r);
    // a hex plan needs one marked row to be read as hex
    if (g.hex && !out.some((r) => r.startsWith(S.SHIFT))) {
      let y = out.length;
      while (mod(y + g.phase, 2) !== 1) { out.push(""); y++; }
      out.push(S.SHIFT);
    }
    const fresh = !loc.shape;
    loc.shape = out.join("\n");
    // a new plan: its keys read in their usual order
    if (fresh) for (const k of ["shape", "legend", "terrain", "origin"]) if (k in loc) { const v = loc[k]; delete loc[k]; loc[k] = v; }
    const drawn = new Set(rows.join(""));
    for (const k of ["legend", "terrain"]) {
      if (!loc[k]) continue;
      for (const c of Object.keys(loc[k])) if (!drawn.has(c)) delete loc[k][c];
      if (!Object.keys(loc[k]).length) delete loc[k];
    }
  }

  /** the content of `loc` moved by (dx, dy) inside its own frame: its origin and its rooms follow */
  shiftFrame(loc, dx, dy) {
    if (!dx && !dy) return;
    if (loc.origin) loc.origin = { x: loc.origin.x - dx, y: loc.origin.y - dy };
    for (const c of this.placed(loc.id)) if (c.origin) c.origin = { x: c.origin.x + dx, y: c.origin.y + dy };
  }

  /** origins are never negative: moves the whole level, or widens the parent's plan */
  normalizeLevel(pid) {
    const P = this.get(pid);
    if (!P) return;
    if (this.surfaceOf(pid)?.form === "sphere") return this.trimTop(pid);
    const placed = this.placed(pid).filter((c) => c.origin);
    let dx = -Math.min(0, ...placed.map((c) => c.origin.x));
    let dy = -Math.min(0, ...placed.map((c) => c.origin.y));
    if (!dx && !dy) return;
    if (this.levelKind(pid) === "hex") dy += mod(dy, 2);
    if (P.shape) {
      const g = this.grid(P);
      g.rows = [...Array(dy)].map(() => []).concat(g.rows.map((r) => [...Array(dx).fill(" "), ...r]));
      this.shiftFrame(P, dx, dy);
      this.writeGrid(P, g);
      if (P.origin && P.parent) this.normalizeLevel(P.parent);
    } else {
      for (const c of placed) c.origin = { x: c.origin.x + dx, y: c.origin.y + dy };
    }
    const prev = this.lastShift?.level === pid ? this.lastShift : { dx: 0, dy: 0 };
    this.lastShift = { level: pid, dx: prev.dx + dx, dy: prev.dy + dy };
  }

  /** a sphere's map does not move: a plan that starts above it loses its empty row there */
  trimTop(pid) {
    for (const c of this.placed(pid)) {
      if (!c.shape || !(c.origin?.y < 0)) continue;
      const g = this.grid(c);
      g.rows = g.rows.slice(-c.origin.y);
      g.phase = 0;
      c.origin = { x: c.origin.x, y: 0 };
      this.writeGrid(c, g);
    }
  }

  /** sets cells of a location's plan; x, y in its own frame, and may be negative (the plan grows) */
  paint(locId, cells) {
    const loc = this.get(locId);
    const sf = loc && this.surfaceOn(loc);
    if (sf) {
      const map = loc.origin ? this.mapOf(locId) : locId, ox = loc.origin?.x || 0, oy = loc.origin?.y || 0;
      // an empty row cannot be taken off above a plan whose own rooms are placed on it
      const inner = sf.form === "sphere" && oy === 1 && this.placed(locId).some((c) => c.origin);
      cells = cells.filter((c) => c.c === " " || (this.onMap(map, ox + c.x, oy + c.y) && (loc.origin ? !(inner && c.y < 0) : c.y >= 0)));
    }
    if (!loc || !cells.length) return;
    const g = this.grid(loc);
    let px = Math.max(0, -Math.min(...cells.map((c) => c.x)));
    let py = Math.max(0, -Math.min(...cells.map((c) => c.y)));
    if (g.hex) py += mod(py, 2);
    if (px || py) {
      g.rows = [...Array(py)].map(() => []).concat(g.rows.map((r) => [...Array(px).fill(" "), ...r]));
      this.shiftFrame(loc, px, py);
    }
    for (const { x, y, c } of cells) {
      const X = x + px, Y = y + py;
      while (g.rows.length <= Y) g.rows.push([]);
      const r = g.rows[Y];
      while (r.length < X) r.push(" ");
      r[X] = c;
    }
    this.writeGrid(loc, g);
    if (loc.parent && loc.origin) this.normalizeLevel(this.mapOf(loc.id));
    this.fixDirections(locId);
  }

  /** places a room that has no plan yet, its first cell at (x, y) of its parent's grid */
  placeAt(locId, x, y, c = ".") {
    const loc = this.get(locId);
    loc.origin = { x, y };
    this.paint(locId, [{ x: 0, y: 0, c }]);
  }

  /** the cells of each placed room of a level, in the level's coordinates; with `level`, only the
   *  rooms on that one of the place's stacked levels (SPEC §8.6, from 0.8) */
  occupancy(pid, level) {
    const map = new Map();
    const stacked = Array.isArray(this.get(pid)?.levels);
    const sf = this.surfaceOf(pid);
    for (const r of this.placed(pid)) {
      if (!r.shape || !r.origin) continue;
      if (stacked && level !== undefined && r.level !== level) continue;
      const g = this.grid(r);
      g.rows.forEach((row, y) => row.forEach((c, x) => {
        if (c === " " || c === "#") return;
        const at = [r.origin.x + x, r.origin.y + y];
        map.set(`${sf ? sf.cell(...at) ?? at : at}`, r.id);
      }));
    }
    return map;
  }

  /** a character free in this location's plan, for a thing or a terrain */
  freeGlyph(loc, prefer = "") {
    const used = new Set([...Object.keys(loc.legend || {}), ...Object.keys(loc.terrain || {}), ...(loc.shape || "")]);
    const name = String(prefer).normalize("NFD").replace(/[^A-Za-z0-9]/g, "");
    for (const c of [...name.slice(0, 1).toUpperCase(), ...name.slice(0, 1).toLowerCase(), ...String(prefer).slice(0, 1), ...GLYPHS]) {
      if (c && !RESERVED.has(c) && !used.has(c)) return c;
    }
    for (let code = 0x3b1; ; code++) { const c = String.fromCodePoint(code); if (!used.has(c)) return c; }
  }
  /** the character that stands for `id` in this location's plan, given one if it has none */
  glyphOf(loc, id, create = true) {
    // the id's own character: a plain key (a list key also holds other things)
    const g = S.glyphsFor(loc.legend, id).find((k) => loc.legend[k] === id) ?? (create ? null : S.glyphFor(loc.legend, id));
    if (g || !create) return g;
    const c = this.freeGlyph(loc, this.nameOf(this.get(id)));
    (loc.legend ||= {})[c] = id;
    return c;
  }
  /**
   * puts `id` on cells of a location's plan ({ x, y } in its frame). A cell that holds other things
   * keeps them: it then holds a list (§8.2, from 0.16) and the world is written in 0.16. A character
   * that fills only that cell takes the list itself; otherwise the cell gets a character of its own
   * and the other cells keep theirs. An id may be named by several keys when one of them is a list.
   */
  stamp(locId, cells, id) {
    const loc = this.get(locId);
    const g = this.grid(loc);
    const count = (k) => (loc.shape ? S.cells(S.parse(loc.shape), k).length : 0);
    const out = [], made = new Map();
    for (const { x, y } of cells) {
      const cur = World.at(g, x, y), held = S.idsAt(loc.legend, cur);
      if (!held.length) { out.push({ x, y, c: this.glyphOf(loc, id) }); continue; }
      if (held.includes(id)) continue;
      if (older(this.doc.version || "0.1", "0.16")) this.doc.version = "0.16";
      const list = [...held, id];
      if (count(cur) === 1) { loc.legend[cur] = list; continue; }
      if (!made.has(cur)) {
        const same = Object.keys(loc.legend).find((k) => Array.isArray(loc.legend[k]) && loc.legend[k].length === list.length && list.every((i) => loc.legend[k].includes(i)));
        const c = same ?? this.freeGlyph(loc, this.nameOf(this.get(id)));
        loc.legend[c] = list;
        made.set(cur, c);
      }
      out.push({ x, y, c: made.get(cur) });
    }
    if (out.length) this.paint(locId, out);
    else if (loc.shape) this.writeGrid(loc, this.grid(loc));
  }
  /**
   * takes the things `ids` off a location's plan: a cell that held only them becomes floor, one that held
   * others keeps them. A list left with one id is that id; when that id has a plain key elsewhere the
   * cell goes back to that key's character (an id is under one plain key only).
   */
  dropIds(loc, ids) {
    const bare = [];
    for (const k of Object.keys(loc.legend || {})) {
      const held = S.legendIds(loc.legend[k]), keep = held.filter((i) => !ids.has(i));
      if (keep.length === held.length) continue;
      if (!keep.length) bare.push(k);
      else loc.legend[k] = keep.length === 1 ? keep[0] : keep;
    }
    const plain = new Map(), merge = new Map();
    for (const k of Object.keys(loc.legend || {})) {
      const v = loc.legend[k];
      if (typeof v !== "string" || bare.includes(k)) continue;
      if (plain.has(v)) merge.set(k, plain.get(v)); else plain.set(v, k);
    }
    const grid = this.grid(loc);
    grid.rows.forEach((r) => r.forEach((c, x) => { if (bare.includes(c)) r[x] = "."; else if (merge.has(c)) r[x] = merge.get(c); }));
    this.writeGrid(loc, grid);
  }
  /** the world's own kinds of ground (§7.6, from 0.11), by key */
  get ownKinds() { return this.info.kinds || {}; }
  /** a kind of ground: { key, name, moves, color, declared, builtin }, or null */
  kind(key) {
    const b = Object.hasOwn(BUILTIN_KINDS, key) ? BUILTIN_KINDS[key] : null, d = Object.hasOwn(this.ownKinds, key) ? this.ownKinds[key] : null;
    return b || d ? { key, name: d?.name || key, moves: d?.moves || b?.moves || "open", color: d?.color || null, declared: !!d, builtin: !!b } : null;
  }
  /** the places whose ground or terrain is this kind */
  usesOfKind(key) {
    return this.doc.objects.filter((o) => o.type === "location" && (o.ground === key || Object.values(o.terrain || {}).includes(key)));
  }
  /** renames a kind of the world, and every place that uses it */
  renameKind(from, to) {
    const k = this.info.kinds;
    if (!k || !(from in k)) return;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(to)) throw new Error("A kind of ground is written in lowercase letters, digits and single hyphens.");
    if (to in k || Object.hasOwn(BUILTIN_KINDS, to)) throw new Error(`There is already a kind “${to}”.`);
    this.info.kinds = Object.fromEntries(Object.entries(k).map(([key, v]) => [key === from ? to : key, v]));
    for (const o of this.usesOfKind(from)) {
      if (o.ground === from) o.ground = to;
      for (const [g, v] of Object.entries(o.terrain || {})) if (v === from) o.terrain[g] = to;
    }
  }
  terrainGlyph(loc, kind) {
    const have = Object.keys(loc.terrain || {}).find((c) => loc.terrain[c] === kind);
    if (have) return have;
    const c = this.freeGlyph(loc, TERRAIN_GLYPH[kind] ?? this.kind(kind)?.name ?? kind);
    (loc.terrain ||= {})[c] = kind;
    return c;
  }
  /** what a cell of a plan is: { kind: floor | road | solid | terrain | thing | passage | empty, id?, terrain? } */
  cellInfo(loc, c) {
    if (c === " ") return { kind: "empty" };
    if (c === ".") return { kind: "floor" };
    if (c === "#") return { kind: "solid" };
    if (loc.terrain?.[c]) return { kind: "terrain", terrain: loc.terrain[c] };
    const ids = S.idsAt(loc.legend, c);
    if (ids.length) return { kind: ids.every((i) => this.get(i)?.type === "passage") ? "passage" : "thing", id: ids[0], ids };
    if (c === "_") return { kind: "road" };
    return { kind: "floor" };
  }

  // ---------- passages ----------

  /** keeps the written directions of a location's passages equal to what its plan shows (SPEC §9.3) */
  fixDirections(locId, hint) {
    for (const p of this.passagesOf(locId)) {
      for (const end of ["a", "b"]) {
        const L = this.get(p[end]);
        const key = end === "a" ? "side_a" : "side_b";
        if (!L?.shape) continue;
        const g = S.glyphFor(L.legend, p.id);
        if (!g) continue;
        const d = this.derivation(L, p);
        const cur = p[key]?.direction;
        if (d.direction) {
          if (COMPASS8.includes(cur) && cur !== d.direction) p[key].direction = d.direction;
        } else if (!cur && hint?.[p.id]?.[end]) {
          (p[key] ||= {}).direction = hint[p.id][end];
        }
      }
    }
  }

  /**
   * A new passage from cells of `fromId` (`cells`: [[x, y]] in its frame, or one cell as x, y).
   * `side`: the grid side of a door in the wall, or null for stairs, a ladder, a trapdoor… in the
   * floor (then `vertical`: up or down).
   * target: { existing: id } | { sibling: name } | { place: name, room: name, kind }
   * A floor passage to a place whose rooms are placed leads to the room at the same spot, and
   * both ends are drawn when the other plan has floor there (floors line up).
   */
  addPassage({ fromId, x, y, cells, side, vertical, nature, name, target }) {
    const from = this.get(fromId);
    cells = cells?.length ? cells : [[x, y]];
    const fg = this.grid(from);
    const compass = side ? this.compass(from, ...cells[0], side) : vertical || "down";
    const map = from.origin ? this.mapOf(from.id) : from.id, sf = this.surfaceOf(map);
    const back = OPPOSITE[compass];
    // a cell of `from` in the frame of the level it is on (floors and levels line up)
    const onLevel = ([cx, cy]) => (from.origin ? [from.origin.x + cx, from.origin.y + cy] : [cx, cy]);
    const across = ([cx, cy]) => {
      const ox = from.origin?.x || 0, oy = from.origin?.y || 0, to_ = side && sf?.step(ox + cx, oy + cy, side);
      return to_ ? [to_[0] - ox, to_[1] - oy] : flatAcross([cx, cy]);
    };
    const flatAcross = ([cx, cy]) => (side ? World.step(fg.hex, World.shifted(fg, cy), cx, cy, side) : [cx, cy]);
    // the other end's cells, in the frame of `levelId`, when it is the level `from` is on
    const acrossIn = (levelId) => {
      if (!side) return null;
      if (levelId === from.id) return cells.map(across);
      if (from.origin && levelId === map) return cells.map((c) => onLevel(across(c)));
      return null;
    };
    let to;
    if (target.existing) {
      to = this.get(target.existing);
      // stairs to a floor: the room of that floor at the same spot
      if (!side && !to.shape) {
        const [lx, ly] = onLevel(cells[0]);
        const room = this.occupancy(to.id).get(`${lx},${ly}`);
        if (room) to = this.get(room);
      }
    } else if (target.sibling !== undefined) {
      to = { id: this.newId(target.sibling, "room"), type: "location", name: target.sibling || undefined, parent: from.parent || from.id };
      if (!to.name) delete to.name;
      // on stacked levels: the same level across a wall, the next one up or down by stairs
      const ls = from.origin && from.level && this.get(from.parent)?.levels;
      if (Array.isArray(ls)) {
        const i = ls.findIndex((l) => l.key === from.level);
        const j = side ? i : compass === "up" ? i + 1 : compass === "down" ? i - 1 : -1;
        if (ls[j]) to.level = ls[j].key;
      }
      this.add(to);
    } else {
      const P = this.get(from.parent);
      const place = { id: this.newId(target.place, "place"), type: "location", name: target.place, parent: P?.parent || P?.id || from.id };
      this.add(place);
      to = this.add({ id: this.newId(target.room || target.place, "room"), type: "location", name: target.room || target.place, parent: place.id });
      this.reindex();
      this.kinds.set(place.id, target.kind || this.kindOf(from));
      this.kinds.set(`level:${place.id}`, target.kind || this.kindOf(from));
      this.kinds.set(to.id, target.kind || this.kindOf(from));
    }
    const p = { id: this.newId(name || `${from.id}-${to.id}`, "passage"), type: "passage" };
    if (name) p.name = name;
    Object.assign(p, { nature, a: from.id, b: to.id });
    this.doc.objects.push(p);
    this.reindex();
    // the passage on the first plan
    this.stamp(from.id, cells.map(([cx, cy]) => ({ x: cx, y: cy })), p.id);
    const hint = { [p.id]: { a: compass, b: back } };
    // a new room on the plan at `list` (cells of its parent's frame): the first places it
    const placeNew = (list) => {
      const [[x0, y0], ...rest] = list;
      this.placeAt(to.id, x0, y0, this.glyphOf(to, p.id));
      if (!rest.length) return;
      const o0 = to.origin;
      // placing may have moved the level: the first cell is now at the room's origin
      const dx = o0.x - x0, dy = o0.y - y0;
      this.paint(to.id, rest.map(([lx, ly]) => ({ x: lx + dx - o0.x, y: ly + dy - o0.y, c: this.glyphOf(to, p.id) })));
    };
    // and on the other end's plan
    if (target.sibling !== undefined) {
      const list = acrossIn(this.mapOf(to.id)) || (to.level && to.level !== from.level ? cells.map(onLevel) : null);
      const occ = list && this.occupancy(this.mapOf(to.id), to.level);
      if (list && list.every(([ax, ay]) => !occ.get(`${ax},${ay}`))) placeNew(list);
      if (!to.origin) {
        delete to.level; // not placed: it gets a level when it is drawn
        // stairs (or a ladder, a trapdoor…) to a room that is on no level: the room gets a plan of
        // its own, made of the passage's cells, so the passage is on the plans of both its ends
        if (!side) {
          this.kinds.set(to.id, this.kindOf(from));
          const x0 = Math.min(...cells.map(([cx]) => cx)), y0 = Math.min(...cells.map(([, cy]) => cy));
          const top = fg.hex ? y0 - mod(y0, 2) : y0; // hex rows keep their offset
          this.paint(to.id, cells.map(([cx, cy]) => ({ x: cx - x0, y: cy - top, c: this.glyphOf(to, p.id) })));
        }
      }
    } else if (target.place !== undefined) {
      // a new place: its first room where the passage leads, on a grid of its own (floors line up)
      let list = cells.map((cc) => onLevel(across(cc)));
      if (this.kindOf(to) !== this.kindOf(from)) list = list.map(([lx, ly]) => [lx - list[0][0], ly - list[0][1]]);
      placeNew(list);
    } else if (to.shape) {
      // a room that exists: the passage on its cells across the wall, or at the same spot below or above
      const list = side ? acrossIn(this.mapOf(to.id)) : cells.map(onLevel);
      if (list) {
        const lg = this.grid(to);
        const ox = to.origin?.x || 0, oy = to.origin?.y || 0;
        // round a cylinder, or a sphere, a plan may go on past the last column of the map
        const here = ([lx, ly]) => (sf && World.at(lg, lx, ly) === " " ? [lx + sf.width, ly] : [lx, ly]);
        const mine = list.map(([lx, ly]) => here([lx - ox, ly - oy]))
          .filter(([lx, ly]) => ["floor", "road", "terrain", "thing", "passage"].includes(this.cellInfo(to, World.at(lg, lx, ly)).kind));
        if (mine.length) this.stamp(to.id, mine.map(([lx, ly]) => ({ x: lx, y: ly })), p.id);
      }
    }
    // a side whose direction the plans cannot show gets it written
    this.reindex();
    this.fixDirections(from.id, hint);
    this.fixDirections(to.id, hint);
    // up and down are always written: a plan only shows compass directions (SPEC §9.3)
    if (!side) { (p.side_a ||= {}).direction = compass; (p.side_b ||= {}).direction = back; }
    if (!p.side_a?.direction && !this.derives(p, "a")) (p.side_a ||= {}).direction = compass;
    if (!p.side_b?.direction && !this.derives(p, "b")) (p.side_b ||= {}).direction = back;
    reorderSides(p);
    return p;
  }
  /** the direction a passage leaves `locId` by, as written */
  passageDir(p, locId) {
    const side = p.a === locId ? p.side_a : p.side_b;
    return side?.direction || null;
  }
  /** whether the plan of that end shows the direction of the passage */
  derives(p, end) {
    const L = this.get(p[end]);
    if (!L?.shape || !S.glyphFor(L.legend, p.id)) return false;
    return !!this.derivation(L, p).direction;
  }

  // ---------- objects ----------

  add(obj) {
    obj.id ||= this.newId(obj.name, obj.type);
    // next to what it belongs with: after its parent and the parent's other children
    let at = -1;
    if (obj.parent) this.doc.objects.forEach((o, i) => { if (o.id === obj.parent || o.parent === obj.parent) at = i; });
    if (at < 0) this.doc.objects.push(obj); else this.doc.objects.splice(at + 1, 0, obj);
    this.reindex();
    return obj;
  }
  addLocation({ name, parent, kind }) {
    const loc = this.add({ id: this.newId(name, "place"), type: "location", name, parent });
    if (kind) this.kinds.set(loc.id, kind);
    return loc;
  }
  /** a contained object; `required` attributes get a first value so the world stays valid */
  addThing(type, parent, name) {
    const o = { id: this.newId(name, type), type };
    if (name) o.name = name;
    o.parent = parent;
    if (type === "mob") o.creatures = [{ name: name || "Creature" }];
    if (type === "event") o.trigger = "";
    if (type === "encounter-table") Object.assign(o, { die: "d6", entries: [{ range: "1-6", text: "" }] });
    return this.add(o);
  }
  /** gives a creature that has no place one (SPEC §10.1: a creature needs a place in a world as prepared): a place, not a template; false when it cannot,
   * and always in a game's copy, which is written only by applying its log (SPEC §4) */
  givePlace(id, parentId) {
    const o = this.get(id), P = this.get(parentId);
    if (this.isGame || !o || o.parent || (o.type !== "mob" && o.type !== "npc") || P?.type !== "location" || P.template) return false;
    this.doc.objects.splice(this.doc.objects.indexOf(o), 1);
    o.parent = parentId;
    this.add(o);
    return true;
  }
  /** makes a world as prepared out of a game's copy (SPEC §5.3): takes `game` off. How things stand stays as the copy has it; false when it is not a copy */
  asPrepared() {
    if (!this.isGame) return false;
    delete this.doc.world.game;
    return true;
  }
  /** puts an object on a cell of a location's plan */
  place(locId, id, x, y) {
    this.stamp(locId, [{ x, y }], id);
  }
  /** takes an object off its location's plan (the cells become floor) */
  unplace(locId, id) {
    const loc = this.get(locId);
    if (!S.glyphFor(loc?.legend, id)) return;
    this.dropIds(loc, new Set([id]));
    this.fixDirections(locId);
  }
  /** where an object is drawn: [{ loc, cells: [[x, y]] }] */
  placements(id) {
    const out = [];
    for (const loc of this.doc.objects) {
      if (loc.type !== "location" || !loc.shape) continue;
      const cells = S.cellsOfId(S.parse(loc.shape), loc.legend, id);
      if (cells.length) out.push({ loc, cells });
    }
    return out;
  }

  /** moves a placed room on its parent's grid; false if it would cover another room */
  move(locId, dx, dy) {
    const loc = this.get(locId);
    if (!loc?.origin) return false;
    if (this.kindOf(loc) === "hex") dy *= 2;
    const map = this.mapOf(loc.id), sf = this.surfaceOf(map);
    const occ = this.occupancy(map, loc.level);
    const g = this.grid(loc);
    for (let y = 0; y < g.rows.length; y++) for (let x = 0; x < g.rows[y].length; x++) {
      const c = g.rows[y][x];
      if (c === " " || c === "#") continue;
      const at = [loc.origin.x + x + dx, loc.origin.y + y + dy];
      if (sf && !this.onMap(map, ...at)) return false;
      const o = occ.get(`${at}`);
      if (o && o !== locId) return false;
    }
    loc.origin = { x: loc.origin.x + dx, y: loc.origin.y + dy };
    this.normalizeLevel(map);
    this.fixDirections(locId);
    for (const p of this.passagesOf(locId)) this.fixDirections(p.a === locId ? p.b : p.a);
    return true;
  }

  // ---------- levels stacked on one grid (SPEC §8.6, from 0.8) ----------
  /** a key for a new level of place pid, from its name */
  levelKey(pid, name) {
    const keys = new Set((this.get(pid)?.levels || []).map((l) => l.key));
    const base = slug(name) || "level";
    let k = base;
    for (let i = 2; keys.has(k); i++) k = `${base}-${i}`;
    return k;
  }
  /** adds a level on top of place pid's; a place without levels first gets one, `firstName`,
   *  holding all its placed rooms. Returns the new level's key. */
  addLevel(pid, name, firstName) {
    const P = this.get(pid);
    if (!Array.isArray(P.levels)) {
      const key = this.levelKey(pid, firstName);
      P.levels = [{ key, name: firstName }];
      for (const r of this.rooms(pid)) if (r.origin) r.level = key;
    }
    const key = this.levelKey(pid, name);
    P.levels.push({ key, name });
    return key;
  }
  renameLevel(pid, key, name) {
    const l = this.get(pid)?.levels?.find((x) => x.key === key);
    if (l && name.trim()) l.name = name.trim();
  }
  /** moves a level one step up (d = 1) or down (d = -1) in the stack */
  moveLevel(pid, key, d) {
    const ls = this.get(pid)?.levels;
    const i = ls?.findIndex((l) => l.key === key) ?? -1, j = i + d;
    if (i < 0 || j < 0 || j >= ls.length) return;
    [ls[i], ls[j]] = [ls[j], ls[i]];
  }
  /** removes an empty level; with one left, the place has no levels any more */
  removeLevel(pid, key) {
    const P = this.get(pid), ls = P?.levels;
    if (!ls || this.rooms(pid).some((r) => r.origin && r.level === key)) return false;
    P.levels = ls.filter((l) => l.key !== key);
    if (P.levels.length <= 1) {
      delete P.levels;
      for (const r of this.rooms(pid)) delete r.level;
    }
    return true;
  }

  /** what deleting an object takes with it, and what still points at it */
  removal(id) {
    const gone = new Set();
    const walk = (oid) => { if (gone.has(oid)) return; gone.add(oid); for (const c of this.children(oid)) walk(c.id); };
    walk(id);
    for (const oid of [...gone]) {
      if (this.get(oid)?.type === "location") for (const p of this.passagesOf(oid)) walk(p.id);
    }
    const refs = [];
    for (const o of this.doc.objects) {
      if (gone.has(o.id)) continue;
      if (o.from && gone.has(o.from)) refs.push(o);
      else if ((o.targets || []).some((t) => gone.has(t)) || (o.key || []).some((t) => gone.has(t))) refs.push(o);
      else if ((o.entries || []).some((e) => gone.has(e.mob))) refs.push(o);
      else if ([o.side_a, o.side_b].some((s) => s && gone.has(s.revealed_by))) refs.push(o);
    }
    return { gone: [...gone].map((i) => this.get(i)).filter(Boolean), refs };
  }
  remove(id) {
    const { gone } = this.removal(id);
    const ids = new Set(gone.map((o) => o.id));
    const touched = new Set();
    for (const loc of this.doc.objects) {
      if (loc.type !== "location" || !loc.legend || ids.has(loc.id)) continue;
      if (!Object.values(loc.legend).some((v) => S.legendIds(v).some((i) => ids.has(i)))) continue;
      this.dropIds(loc, ids);
      touched.add(loc.id);
    }
    this.doc.objects = this.doc.objects.filter((o) => !ids.has(o.id));
    for (const o of this.doc.objects) {
      if (o.targets) { o.targets = o.targets.filter((t) => !ids.has(t)); if (!o.targets.length) delete o.targets; }
      if (o.key) { o.key = o.key.filter((t) => !ids.has(t)); if (!o.key.length) delete o.key; }
      for (const e of o.entries || []) if (ids.has(e.mob)) delete e.mob;
      for (const s of [o.side_a, o.side_b]) if (s && ids.has(s.revealed_by)) delete s.revealed_by;
    }
    ids.forEach((i) => this.retired.add(i));
    this.reindex();
    touched.forEach((l) => this.fixDirections(l));
  }

  // ---------- the hierarchy ----------

  /** places of the world with this name (case and accents aside), but `exceptId` */
  sameName(name, exceptId) {
    const k = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    if (!k(name)) return [];
    return this.doc.objects.filter((o) => o.type === "location" && !o.template && o.id !== exceptId && k(this.nameOf(o)) === k(name));
  }
  /** whether `id` is `ancestorId` or inside it */
  within(id, ancestorId) { return this.ancestors(id).some((o) => o.id === ancestorId); }
  /** the places `id` may move into: not itself, nor inside itself, nor where it is */
  parentsFor(id) {
    const o = this.get(id);
    return this.doc.objects.filter((l) => l.type === "location" && !l.template && l.id !== o?.parent && !this.within(l.id, id));
  }
  /**
   * moves a place under another parent. Placed on its old parent's plan, it keeps its spot on the
   * new one, moved right until it covers no other room. Ids never change.
   */
  reparent(id, parentId) {
    const o = this.get(id), P = this.get(parentId);
    if (!o || !P || o === this.root || this.within(parentId, id)) return false;
    const was = o.parent;
    o.parent = parentId;
    // after its new siblings in the list, as a new object would be
    this.doc.objects.splice(this.doc.objects.indexOf(o), 1);
    this.reindex();
    let at = -1;
    this.doc.objects.forEach((x, i) => { if (x.id === parentId || x.parent === parentId) at = i; });
    this.doc.objects.splice(at + 1, 0, o);
    this.reindex();
    // its level was its old parent's: on the new one it goes on the lowest level, if there are levels
    if (Array.isArray(P.levels) && o.origin) o.level = P.levels[0].key; else delete o.level;
    if (o.origin && o.shape) {
      const map = this.mapOf(id), sf = this.surfaceOf(map);
      const occ = this.occupancy(map, o.level);
      const g = this.grid(o);
      const on = (dx) => !sf || (g.hex && g.rows.every((r, y) => r.every((c, x) => c === " " || this.onMap(map, o.origin.x + x + dx, o.origin.y + y))));
      const free = (dx) => g.rows.every((r, y) => r.every((c, x) => c === " " || c === "#" || !occ.get(`${o.origin.x + x + dx},${o.origin.y + y}`) || occ.get(`${o.origin.x + x + dx},${o.origin.y + y}`) === id));
      let dx = 0;
      while (!(free(dx) && on(dx)) && dx < 1000) dx++;
      // no room for it on a cylinder or a sphere: it keeps its plan, and is not on the map
      if (on(dx)) o.origin = { x: o.origin.x + dx, y: o.origin.y }; else delete o.origin;
      this.normalizeLevel(map);
    }
    if (was) this.reindex();
    this.fixDirections(id);
    for (const p of this.passagesOf(id)) this.fixDirections(p.a === id ? p.b : p.a);
    return true;
  }
  /** puts a place inside a new place, which takes its spot under the old parent */
  wrap(id, name) {
    const o = this.get(id);
    if (!o || o === this.root) return null;
    const P = this.add({ id: this.newId(name, "place"), type: "location", name, parent: o.parent });
    // the new place has no plan of its own: it holds the room where it was
    this.kinds.set(`level:${P.id}`, this.kindOf(o));
    this.reparent(id, P.id);
    return P;
  }

  // ---------- versions ----------

  /** brings a world of an older version to this one; returns what it changed, for the user */
  upgrade({ levelName = (i) => `Level ${i + 1}` } = {}) {
    const notes = [];
    const v = this.doc.version || "0.1";
    if (!older(v, FORMAT_VERSION)) return notes;
    if (older(v, "0.4")) {
      // doors without closure were open before 0.4
      let n = 0;
      for (const p of this.doc.objects) if (p.type === "passage" && ["door", "gate", "trapdoor"].includes(p.nature) && !p.closure) { p.closure = "open"; n++; }
      if (n) notes.push(["{0} doors had no closure: written “open”, as version {1} meant.", n, v]);
    }
    if (older(v, "0.5")) {
      // "_" is a road since 0.5: a key "_" gets another character
      for (const loc of this.doc.objects) {
        for (const k of ["legend", "terrain"]) {
          if (loc.type !== "location" || !loc[k] || !("_" in loc[k])) continue;
          const c = this.freeGlyph(loc, "");
          loc[k][c] = loc[k]._;
          delete loc[k]._;
          loc.shape = loc.shape.split("_").join(c);
          notes.push(["In {0}, the character “_” (a road since 0.5) is now “{1}”.", this.nameOf(loc), c]);
        }
      }
    }
    if (older(v, "0.6")) {
      // from 0.6, stairs and the like going up or down are in the floor even against a wall
      const moved = [];
      for (const p of this.doc.objects) {
        if (p.type !== "passage" || !FLOOR_NATURES.has(p.nature)) continue;
        for (const end of ["a", "b"]) {
          const L = this.get(p[end]), dir = p[`side_${end}`]?.direction;
          if (L?.shape && (dir === "up" || dir === "down") && S.glyphFor(L.legend, p.id) && S.derive(S.parse(L.shape), L.legend, p.id, this.up(L)).gridDir) { moved.push(this.nameOf(p)); break; }
        }
      }
      if (moved.length) notes.push(["Stairs, ladders and trapdoors against a wall are now in the floor, not in the wall (version 0.6): {0}. If one was a doorway onto stairs, make it a door going down.", moved.join(", ")]);
    }
    if (older(v, "0.7")) {
      // the scenario left the format in 0.7: quests, nodes, what sits in them and where clues lead
      // are taken out of the world and kept in this.story, for the user to save apart
      const story = takeStory(this.doc);
      if (story) {
        this.story = story;
        notes.push(["The story is no longer part of a world (version 0.7): its quests and scenes ({0}) and where its clues lead were taken out. Download them below to keep them; the file you opened still has them too.", story.objects.filter((o) => o.type === "quest" || o.type === "node").length]);
      }
    }
    if (older(v, "0.8")) {
      // from 0.8, rooms joined by stairs under one place are on levels of it (SPEC §8.6): the
      // levels their passages imply, from the bottom up
      const rw = coreReadWorld({ ...this.doc, version: "0.8" });
      const split = [];
      for (const P of this.doc.objects) {
        if (P.type !== "location" || P.template || P.levels) continue;
        const inferred = rw.inferLevels(P.id);
        if (!inferred || inferred.length < 2) continue;
        P.levels = inferred.map((l, i) => ({ key: `level-${i + 1}`, name: levelName(i) }));
        inferred.forEach((l, i) => { for (const id of l.rooms) { const r = this.get(id); if (r) r.level = `level-${i + 1}`; } });
        split.push(this.nameOf(P));
      }
      if (split.length) notes.push(["Rooms joined by stairs in one place are now on levels of it (version 0.8): {0}. Their levels are named “{1}”, “{2}”…: rename them in the place’s panel.", split.join(", "), levelName(0), levelName(1)]);
    }
    if (older(v, "0.10")) {
      // `bounded: false` was ignored before 0.10 (every place was bounded): written true, or raising the version would make the place open ground
      let n = 0;
      for (const p of this.doc.objects) if (p.type === "location" && p.bounded === false) { p.bounded = true; n++; }
      if (n) notes.push(["{0} places said “not bounded”, which version {1} ignored: written as bounded, as it meant.", n, v]);
    }
    if (older(v, "0.11")) {
      // from 0.11 a place's ground also says how the party moves there (§7.6)
      const slow = this.doc.objects.filter((o) => o.type === "location" && BUILTIN_KINDS[o.ground] && BUILTIN_KINDS[o.ground].moves !== "open");
      if (slow.length) notes.push(["From version 0.11 a place's ground also says how the party moves there: {0} places of forest, heath, marsh, mountains or snow are now difficult ground.", slow.length]);
    }
    this.doc.version = FORMAT_VERSION;
    notes.unshift(["This world was written for version {0} of the format; it is saved in version {1}.", v, FORMAT_VERSION]);
    this.reindex();
    return notes;
  }
}

/** takes the story out of an older world (SPEC §12): quests, nodes and what sits in them, a
 * clue's node and leads_to, and targets pointing into the story; null when there is none */
export function takeStory(doc) {
  const by = new Map(doc.objects.map((o) => [o.id, o]));
  const inStory = (o) => { for (const seen = new Set(); o && !seen.has(o.id); seen.add(o.id), o = by.get(o.parent)) if (o.type === "quest" || o.type === "node") return true; return false; };
  const objects = doc.objects.filter(inStory), ids = new Set(objects.map((o) => o.id)), clues = [];
  for (const o of doc.objects) {
    if (ids.has(o.id)) continue;
    if (o.type === "clue" && (o.node || o.leads_to)) {
      clues.push({ clue: o.id, ...(o.node && { node: o.node }), ...(o.leads_to && { leads_to: o.leads_to }) });
      delete o.node; delete o.leads_to;
    }
    if (o.targets?.some((t) => ids.has(t))) { o.targets = o.targets.filter((t) => !ids.has(t)); if (!o.targets.length) delete o.targets; }
  }
  if (!objects.length && !clues.length) return null;
  doc.objects = doc.objects.filter((o) => !ids.has(o.id));
  return { format: "openworld-scenario", draft: "Taken out of the world when it moved to OWF 0.7, which no longer holds the scenario. The format of this file is not specified yet.", world: doc.world?.title || "", objects, clues };
}

// a passage reads better with its sides after its ends
function reorderSides(p) {
  for (const k of ["side_a", "side_b"]) if (p[k]) { const v = p[k]; delete p[k]; p[k] = v; }
}

export { S as DMShape };
