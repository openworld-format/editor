// OpenWorld Editor: draws and edits an OpenWorld Format world in the element it is mounted in.
import { defeated } from "openworld-core";
import { World, readWorld, blankWorld, THINGS, NATURES, FLOOR_NATURES, FORMAT_VERSION, BUILTIN_KINDS, MOVES, DMShape as S } from "./model.js";
import { FIELDS, MORE, SIDE, WORLD_FIELDS, TYPE_LABEL, checkText, parseCheck, parseTravelHours, parseTravelChance, travelFrom, dayFrom, usedWith, DAWN, DUSK, lightFrom, usualReaches, isSource, LIGHTS, LIGHT_SOURCES, ruleNotes, isCondition, isHalves, lightSplit, lightHalfWith } from "./fields.js";
import { LOCALES } from "./locales.js";
import { markX } from "./marks.js";
import { gestures, groundPaths, groundPatterns } from "openworld-map";

const ROW_H = Math.sqrt(3) / 2;
const mod = (n, m) => ((n % m) + m) % m;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const BRUSHES = [
  ["floor", "Floor"], ["road", "Road"], ["difficult", "Difficult"], ["shallow-water", "Shallow water"],
  ["deep-water", "Deep water"], ["impassable", "Impassable"], ["solid", "Solid"], ["erase", "Erase"],
];
const BRUSH_TITLE = { difficult: "Difficult terrain: rubble, undergrowth, mud…", impassable: "Impassable: a cliff, a rock face, a thicket no one gets through", solid: "Solid: a pillar, a block of rock, not part of the room", erase: "Erase: the cell is no longer part of the room" };
const BRUSH_CHAR = { floor: ".", road: "_", solid: "#", erase: " " };
// the built-in kinds offered as a place's ground (SPEC §7.6); the terrain kinds are brushes
const GROUND_KINDS = ["grassland", "farmland", "heath", "scrub", "forest", "hills", "mountains", "marsh", "desert", "snow", "water", "paved"];
const MOVES_LABEL = { open: "open ground", difficult: "difficult ground", wade: "wading", swim: "swimming", impassable: "impassable" };
const MOVES_CLASS = { difficult: "c-difficult", wade: "c-shallow-water", swim: "c-deep-water", impassable: "c-impassable" };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
// what may sit inside what (SPEC §6.3), for "add inside"
const INSIDE = {
  location: THINGS, passage: ["mob", "trap", "fixture", "event", "npc", "loot", "document"],
  npc: ["loot", "document", "mob", "trap", "fixture", "event", "service"], fixture: THINGS.filter((t) => t !== "npc"),
  loot: THINGS.filter((t) => t !== "npc"), event: THINGS.filter((t) => t !== "npc"), mob: ["loot", "document"],
};
const older = (a, b) => {
  const [x, y] = String(a).split(".").map(Number), [u, v] = String(b).split(".").map(Number);
  return x < u || (x === u && y < v);
};

let CURRENT = null; // the editor on the page

/**
 * Shows the editor in `element`.
 * @param {Element|string} element  the element to draw into (or a CSS selector); give it a height
 * @param {object} options
 *   world       the world to edit: an .owf object or its JSON text. Without it, the world kept in
 *               this browser is reopened, else a new world is started.
 *   fileName    the name to download it as (default: from the world's title)
 *   onChange    (world) => {}: called with a copy of the world after each change. When given, the
 *               page keeps the world and the editor stores nothing.
 *   storageKey  without onChange, the localStorage key the world is kept under
 *               (default "openworld-editor:world"); false: keep nothing
 *   preview     the OpenWorld Viewer (window.OpenWorldViewer, or the module): adds a Preview button
 *   home        { href, label, title }: a link before the world's title, back to the host's page
 *   actions     [{ label, onSelect }]: more buttons in the top bar
 *   locale      "en" (default), "fr", or { "English text": "translation" }
 *   setTitle    false: leave document.title alone
 * @returns {{ getWorld, getText, setWorld, destroy }}
 */
export function mount(element, options = {}) {
  const ROOT = typeof element === "string" ? document.querySelector(element) : element;
  if (!ROOT) throw new Error("OpenWorldEditor.mount: no element to draw into.");
  if (CURRENT) CURRENT.destroy();
  const OPT = options;
  const DICT = OPT.locale && typeof OPT.locale === "object" ? OPT.locale : LOCALES[OPT.locale] || {};
  const t = (s, ...a) => String(DICT[s] ?? s).replace(/\{(\d)\}/g, (_, i) => a[i] ?? "");
  const CLEANUP = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); CLEANUP.push(() => target.removeEventListener(type, fn, opts)); };
  const STORE = OPT.onChange || OPT.storageKey === false ? null : OPT.storageKey || "openworld-editor:world";

  ROOT.classList.add("owe", "owm");
  ROOT.innerHTML = template();
  const $ = (sel) => ROOT.querySelector(sel);
  const svg = $(".plan");
  const canvas = $(".canvas");
  const tip = $(".tip");
  const dlg = $(".dlg");

  // ---------- state ----------
  let W = null; // the World
  let FMT = { indent: 2, newline: true };
  let FILE = null; // the file name, when it came from a file
  let DIRTY = false; // changed since opened or downloaded
  let SEL = null; // the selected object's id, or "world"
  let LEVEL = null; // the location whose inside is drawn: its own plan and its placed rooms
  let ACTIVE = null; // the location painted on
  const LVKEY = new Map(); // a place with stacked levels -> the level shown (SPEC §8.6)
  let LV_ONLY = false; // the other levels hidden, not faded
  let TOOL = "select";
  let BRUSH = "floor";
  let SHAPE = "rect"; // paint a rectangle, or cell by cell
  let THING = "mob";
  let PENDING = null; // an object waiting to be put on the plan
  let U = 30; // pixels per cell
  let VIEW = { minX: 0, minY: 0 };
  let GEO = { hex: false, phase: 0 };
  let STROKE = null;
  let PSTROKE = null; // a passage being drawn: { loc, side, start, cells }
  let LAST_NATURE = "door"; // what a door between two rooms is made as, until changed
  let PV = null; // the preview viewer
  const UNDO = [], REDO = [];

  function template() {
    const home = OPT.home?.href ? `<a class="home-link" href="${esc(OPT.home.href)}" title="${esc(OPT.home.title || "")}">${esc(OPT.home.label || "Home")}</a>` : "";
    const actions = (OPT.actions || []).map((a, i) => `<button class="btn" data-action="${i}">${esc(a.label)}</button>`).join("");
    return `<header class="topbar">
      <h1>${home}<button class="world-title" data-sel="world" title="${esc(t("The world: title, game system, cell size, kinds of ground"))}"></button></h1>
      <div class="top-actions">
        <button class="btn" data-new>${esc(t("New"))}</button>
        <label class="btn">${esc(t("Open"))}<input data-open type="file" accept=".owf,.json,application/json" hidden></label>
        <button class="btn" data-download title="${esc(t("Save the world as an .owf file"))}">${esc(t("Download .owf"))}</button>
        <span class="sep"></span>
        <button class="btn" data-undo title="${esc(t("Undo"))} (Ctrl+Z)" aria-label="${esc(t("Undo"))}">↶</button>
        <button class="btn" data-redo title="${esc(t("Redo"))} (Ctrl+Shift+Z)" aria-label="${esc(t("Redo"))}">↷</button>
        ${OPT.preview ? `<button class="btn primary" data-preview title="${esc(t("See it in the viewer"))}">${esc(t("Preview"))}</button>` : ""}
        ${actions}
      </div>
    </header>
    <div class="body">
      <aside class="tree-pane" aria-label="${esc(t("Places"))}">
        <div class="pane-head">${esc(t("Places"))}</div>
        <nav class="tree"></nav>
      </aside>
      <section class="work">
        <div class="toolbar">
          <div class="tools" role="toolbar">
            <button data-tool="select" title="${esc(t("Select (Esc)"))}">${esc(t("Select"))}</button>
            <button data-tool="paint" title="${esc(t("Paint cells (P)"))}">${esc(t("Paint"))}</button>
            <button data-tool="passage" title="${esc(t("Doors, stairs and other passages (D)"))}">${esc(t("Passage"))}</button>
            <button data-tool="thing" title="${esc(t("Creatures, loot, traps… (T)"))}">${esc(t("Thing"))}</button>
          </div>
          <div class="tool-opts"></div>
          <div class="zoom">
            <button class="btn" data-zoom="-1" aria-label="${esc(t("Zoom out"))}">−</button>
            <button class="btn" data-zoom="1" aria-label="${esc(t("Zoom in"))}">+</button>
          </div>
        </div>
        <div class="levelbar"></div>
        <div class="stage"><div class="canvas"><svg class="plan" xmlns="http://www.w3.org/2000/svg"></svg><div class="tip" hidden></div></div><div class="empty-hint" hidden></div></div>
      </section>
      <aside class="panel" aria-live="polite"></aside>
    </div>
    <dialog class="dlg"></dialog>
    <div class="preview" hidden>
      <div class="preview-bar"><strong>${esc(t("Preview"))}</strong><span class="quiet">${esc(t("as the viewer shows it; changes made here are not kept"))}</span><button class="btn" data-preview-close>${esc(t("Back to the editor"))}</button></div>
      <div class="preview-body"></div>
    </div>
    <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      ${groundPatterns(6, "owe")}
    </defs></svg>`;
  }

  // ---------- loading and saving ----------

  function load(world, name, kinds) {
    let doc, fmt = { indent: 2, newline: true };
    if (typeof world === "string") { const r = readWorld(world); doc = r.doc; fmt = { indent: r.indent, newline: r.newline }; }
    else {
      doc = structuredClone(world);
      if (!doc || doc.format !== "openworld" || !Array.isArray(doc.objects)) throw new Error(t("This file is not a valid OpenWorld Format file."));
    }
    const w = new World(doc, { kinds });
    if (!w.root) throw new Error(t("No root location (a location without a parent)."));
    const notes = w.upgrade({ levelName: (i) => t("Level {0}", i + 1) });
    if (older(FORMAT_VERSION, w.doc.version)) notes.push(["This world follows version {0} of the format, newer than this editor ({1}). What the editor does not know is kept as it is.", w.doc.version, FORMAT_VERSION]);
    W = w; FMT = fmt; FILE = name || null; DIRTY = false;
    UNDO.length = REDO.length = 0;
    PENDING = null;
    select(W.root.id);
    STORY = w.story || null;
    if (notes.length) message(t("Opened"), notes.map((n) => t(n[0], ...n.slice(1))), STORY ? `<button type="button" class="btn" data-story>${esc(t("Download the story"))}</button>` : "");
    if (notes.length) save();
  }

  const text = () => JSON.stringify(W.doc, null, FMT.indent) + (FMT.newline ? "\n" : "");
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (OPT.onChange) OPT.onChange(structuredClone(W.doc));
      if (STORE) {
        try { localStorage.setItem(STORE, JSON.stringify({ text: text(), name: FILE, kinds: [...W.kinds], dirty: DIRTY })); }
        catch (err) { console.warn("openworld-editor: the world could not be kept in this browser", err); }
      }
    }, 250);
  }
  CLEANUP.push(() => clearTimeout(saveTimer));

  const fileBase = () => (FILE || "").replace(/\.(owf|json)$/i, "") || (W.info.title || "world").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "world";
  function download(body = text(), name = FILE || `${fileBase()}.owf`) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (body === text()) { DIRTY = false; save(); }
  }
  // the story of an older world, taken out when it was opened (SPEC §12)
  let STORY = null;
  const downloadStory = () => STORY && download(JSON.stringify(STORY, null, 2) + "\n", `${fileBase()}.scenario.json`);

  // ---------- changes and undo ----------

  const snapshot = () => JSON.stringify({ doc: W.doc, kinds: [...W.kinds] });
  function begin() {
    UNDO.push(snapshot());
    if (UNDO.length > 300) UNDO.shift();
    REDO.length = 0;
  }
  function done({ panel = true } = {}) {
    W.reindex();
    DIRTY = true;
    if (SEL && SEL !== "world" && !W.get(SEL)) select(W.root.id, false);
    if (ACTIVE && !W.get(ACTIVE)) ACTIVE = LEVEL && W.get(LEVEL) ? LEVEL : W.root.id;
    if (!W.get(LEVEL)) LEVEL = levelOf(W.get(ACTIVE));
    render({ panel });
    save();
  }
  function edit(fn, opts) {
    // a game's copy is written only by applying its log (SPEC §4): the editor shows it and does not change it
    if (W.isGame && !opts?.unlock) { note(t("This is a game’s copy: a game is changed in the viewer, not here. To work on the world, make a world as prepared from it.")); return render(); }
    begin();
    try { fn(); } catch (err) { console.error(err); restore(UNDO.pop()); note(err.message); }
    done(opts);
  }
  function restore(s) {
    if (!s) return;
    const o = JSON.parse(s);
    const retired = W.retired;
    W = new World(o.doc, { kinds: o.kinds });
    W.retired = retired;
  }
  function undo() {
    if (!UNDO.length) return;
    REDO.push(snapshot());
    restore(UNDO.pop());
    done();
  }
  function redo() {
    if (!REDO.length) return;
    UNDO.push(snapshot());
    restore(REDO.pop());
    done();
  }

  // ---------- selection and levels ----------

  /** the location whose inside shows `loc`: its parent if it is placed there, else itself */
  function levelOf(loc) {
    if (!loc) return W.root.id;
    // a group and its parts are drawn on the map they are placed on (OWF 0.12, §7.7)
    if (W.isGroup(loc) && W.mapOf(loc.id)) return W.mapOf(loc.id);
    // a site on one cell of its parent's map (OWF 0.9, §7.4) opens on its own map, when it has one
    const siteMark = !loc.shape && loc.site && loc.origin;
    if (loc.origin && W.mapOf(loc.id) && !(siteMark && W.rooms(loc.id).length)) return W.mapOf(loc.id);
    if (W.rooms(loc.id).length || loc.shape || !loc.parent) return loc.id;
    return loc.parent;
  }
  const drawnHere = (loc) => loc && (loc.id === LEVEL || (W.mapOf(loc.id) === LEVEL && (loc.origin || !loc.shape || W.isGroup(loc))));

  function select(id, draw = true) {
    SEL = id;
    PENDING = null;
    const o = id === "world" ? null : W.get(id);
    let loc = !o ? null : o.type === "location" ? o : o.type === "passage" ? W.get(o.a) : W.placeOf(id);
    if (o?.type === "passage" && !drawnHere(loc) && drawnHere(W.get(o.b))) loc = W.get(o.b);
    if (loc) {
      if (!drawnHere(loc)) LEVEL = levelOf(loc);
      ACTIVE = loc.id;
      if (loc.origin && loc.level && stackOf(loc.parent)) LVKEY.set(loc.parent, loc.level);
    }
    if (!LEVEL || !W.get(LEVEL)) LEVEL = levelOf(W.root);
    if (!ACTIVE || !W.get(ACTIVE)) ACTIVE = LEVEL;
    if (draw) render();
  }
  function setTool(tool) {
    TOOL = tool;
    PENDING = null;
    PSTROKE = null;
    // a passage may start from any room: none is singled out
    if (tool === "passage") { SEL = null; ACTIVE = LEVEL; return render(); }
    render({ panel: false });
  }
  function openInside(id) {
    LEVEL = id;
    ACTIVE = id;
    SEL = id;
    render();
  }

  // ---------- rendering ----------

  function render({ panel = true } = {}) {
    const title = W.info.title || t("Untitled world");
    $(".world-title").textContent = title;
    $(".world-title").classList.toggle("sel", SEL === "world");
    if (OPT.setTitle !== false) document.title = `${title} — ${t("OpenWorld Editor")}`;
    $("[data-undo]").disabled = !UNDO.length;
    $("[data-redo]").disabled = !REDO.length;
    ROOT.querySelectorAll("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === TOOL)));
    ROOT.dataset.current = TOOL;
    renderToolOpts();
    renderTree();
    renderLevel();
    if (panel) { renderPanel(); lockPanel(); }
    else updatePanelHead();
  }

  function renderToolOpts() {
    const box = $(".tool-opts");
    if (TOOL === "paint") {
      box.innerHTML = `<span class="seg"><button data-shape="rect" aria-pressed="${SHAPE === "rect"}" title="${esc(t("Drag to paint a rectangle"))}">▭ ${esc(t("Rectangle"))}</button><button data-shape="cell" aria-pressed="${SHAPE === "cell"}" title="${esc(t("Drag to paint cell by cell"))}">✎ ${esc(t("Cells"))}</button></span>` + BRUSHES.map(([k, label]) => `<button class="brush b-${k}" data-brush="${k}" aria-pressed="${BRUSH === k}" title="${esc(t(BRUSH_TITLE[k] || label))}"><span class="sw"></span>${esc(t(label))}</button>`).join("")
        // the world's own kinds of ground (OWF 0.11)
        + Object.entries(W.ownKinds).filter(([k]) => !Object.hasOwn(BUILTIN_KINDS, k)).map(([k, d]) => `<button class="brush b-own" data-brush="${esc(k)}" aria-pressed="${BRUSH === k}" title="${esc(`${d.name || k}: ${t(MOVES_LABEL[d.moves] || "open ground")}`)}"><span class="sw ${MOVES_CLASS[d.moves] ? `sw-${esc(d.moves)}` : ""}"${HEX_COLOR.test(d.color || "") ? ` style="background-color:${d.color}"` : ""}></span>${esc(d.name || k)}</button>`).join("");
    } else if (TOOL === "thing") {
      box.innerHTML = PENDING
        ? `<span class="quiet">${esc(t("Click a cell to put “{0}” there.", W.nameOf(W.get(PENDING))))}</span> <button class="btn" data-cancel-pending>${esc(t("Cancel"))}</button>`
        : `<label>${esc(t("Add"))} <select data-thing>${THINGS.map((k) => `<option value="${k}"${k === THING ? " selected" : ""}>${esc(t(TYPE_LABEL[k]))}</option>`).join("")}</select></label>`;
    } else box.innerHTML = "";
  }

  /** what a game's copy is, and the one way out of it (SPEC §4, §5.3) */
  function gameNote(cls = "") {
    if (!W.isGame) return "";
    return `<div class="note ${cls}"><p>${esc(t("A game’s copy of {0}: it says how things are now.", W.info.game?.of?.title || W.info.title || ""))} ${esc(t("It is shown here, not changed: a game is changed in the viewer."))}</p>
      <button class="btn small" data-make-prepared title="${esc(t("Takes the game off: how things stand now stays as it is, and you save the world as a new file."))}">${esc(t("Make a world as prepared from this copy"))}</button></div>`;
  }
  /** a game's copy is read-only: its fields and buttons are off, links and selection stay */
  function lockPanel() {
    if (!W.isGame) return;
    $(".panel").querySelectorAll("input, select, textarea, button:not([data-sel], .link, [data-make-prepared])").forEach((e) => { e.disabled = true; });
  }
  function renderTree() {
    const node = (loc, depth) => {
      if (depth > 40) return "";
      const kids = W.rooms(loc.id);
      const cls = [loc.id === SEL ? "sel" : "", loc.id === ACTIVE ? "active" : "", loc.id === LEVEL ? "level" : ""].join(" ");
      return `<li><button class="node ${cls}" data-sel="${esc(loc.id)}"${loc === W.root ? "" : ` draggable="true" data-drag="${esc(loc.id)}"`}>${esc(W.nameOf(loc))}${loc.shape || W.placed(loc.id).some((r) => r.origin) ? "" : `<small>${esc(t("no plan"))}</small>`}</button>${kids.length ? `<ul>${kids.map((k) => node(k, depth + 1)).join("")}</ul>` : ""}</li>`;
    };
    const orphans = W.doc.objects.filter((o) => o.type === "location" && !o.template && o.parent && !W.get(o.parent));
    const game = gameNote("game-note");
    const loose = W.atLarge();
    const lost = loose.length ? `<div class="pane-head">${esc(t("Whereabouts unknown"))}</div><ul class="list lost">${loose.map((o) => `<li><span class="dot t-${esc(o.type)}"></span><button class="node${o.id === SEL ? " sel" : ""}" data-sel="${esc(o.id)}">${esc(W.nameOf(o))}</button></li>`).join("")}</ul>` : "";
    $(".tree").innerHTML = game + `<ul>${node(W.root, 0)}</ul>` + lost + (orphans.length ? `<div class="pane-head">${esc(t("Outside the world"))}</div><ul>${orphans.map((o) => node(o, 0)).join("")}</ul>` : "");
  }

  // the level drawn: the owner's own plan at (0, 0) and its placed rooms, in the owner's frame
  function levelItems() {
    const O = W.get(LEVEL);
    const items = [];
    const k = curLevel();
    if (O?.shape) items.push({ loc: O, ox: 0, oy: 0, g: W.grid(O), owner: true });
    for (const r of W.placed(LEVEL)) if (r.shape && r.origin && (k === undefined || r.level === k)) items.push({ loc: r, ox: r.origin.x, oy: r.origin.y, g: W.grid(r) });
    // a site on one cell (OWF 0.9), or on the cells of its footprint (0.12): drawn as them, not painted
    for (const r of W.placed(LEVEL)) if (!r.shape && r.site && r.origin && (k === undefined || r.level === k))
      items.push({ loc: r, ox: r.origin.x, oy: r.origin.y, g: W.grid({ ...r, shape: typeof r.footprint === "string" ? r.footprint : S.siteText(W.levelKind(LEVEL) === "hex", r.origin.y) }), site: true });
    return items;
  }
  /** the placed rooms of the other stacked levels, drawn faded behind */
  function otherItems() {
    const k = curLevel();
    if (k === undefined) return [];
    return W.placed(LEVEL).filter((r) => r.shape && r.origin && r.level !== k).map((r) => ({ loc: r, ox: r.origin.x, oy: r.origin.y, g: W.grid(r) }));
  }
  /** the stacked levels of a place, bottom to top, or null */
  const stackOf = (pid) => { const ls = W.get(pid)?.levels; return Array.isArray(ls) && ls.length ? ls : null; };
  /** the level of the place drawn that is shown and painted on; undefined without levels */
  function curLevel(pid = LEVEL) {
    const ls = stackOf(pid);
    if (!ls) return undefined;
    const k = LVKEY.get(pid);
    if (ls.some((l) => l.key === k)) return k;
    // the level with a way out of the place, as the viewer opens it; else the lowest
    const rooms = W.placed(pid).filter((r) => r.origin);
    const out = rooms.find((r) => W.passagesOf(r.id).some((p) => { const o = W.get(p.a === r.id ? p.b : p.a); return o && o.parent !== pid; }));
    return out?.level ?? ls[0].key;
  }
  // the level's grid (openworld-core): which rows are shifted, where cells are
  const shifted = (y) => GEO.hex && mod(y + GEO.phase, 2) === 1;
  let GRID = S.grid(false);
  const centre = (x, y) => GRID.centre(x, y);
  const corners = (x, y) => GRID.corners(x, y);
  const DIRS = () => (GEO.hex ? S.HEX : S.GRID);
  const px = ([x, y]) => [((x - VIEW.minX) * U).toFixed(1), ((y - VIEW.minY * (GEO.hex ? ROW_H : 1)) * U).toFixed(1)];
  const poly = (pts) => "M" + pts.map((p) => px(p).join(" ")).join("L") + "Z";
  function edgePts(x, y, d) { const [ax, ay, bx, by] = GRID.edge(x, y, d); return [[ax, ay], [bx, by]]; }

  let SURF = null; // the cylinder or the sphere that the level drawn is, unfolded; null for a flat one
  /** the cells of a plan drawn at (ox, oy): whether it has the one across a side, or null when there is no such side */
  function sidesOf(g, ox, oy) {
    const has = (x, y) => { const c = World.at(g, x - ox, y - oy); return c !== " " && c !== "#"; };
    if (!SURF) return (x, y, d) => has(...World.step(GEO.hex, shifted(y), x, y, d));
    const own = new Set();
    g.rows.forEach((r, y) => r.forEach((c, x) => { if (c !== " " && c !== "#") own.add(`${SURF.cell(ox + x, oy + y)}`); }));
    return (x, y, d) => { const c = SURF.step(x, y, d); return c ? own.has(`${c}`) : null; };
  }

  // whether side d of a passage's cells is where the passage is (the rest of their outline is wall)
  let DOORS = new Map();
  function doorSide(loc, pid, d) {
    const key = `${loc.id} ${pid}`;
    if (!DOORS.has(key)) {
      const p = W.get(pid);
      const sh = W.laid(loc);
      const r = p ? W.derivation(loc, p) : {};
      let gd = r.gridDir || null;
      if (!gd && r.reason === "ambiguous") {
        // a corner: the side its direction names, else the first one it could be
        const cells = S.cellsOfId(sh, loc.legend, pid);
        const common = sh.dirs.filter((dd) => cells.every(([x, y]) => S.outward(sh, x, y).includes(dd)));
        const w = W.passageDir(p, loc.id);
        gd = common.find((dd) => W.compass(loc, ...cells[0], dd) === w) || common[0] || null;
      }
      DOORS.set(key, gd);
    }
    return DOORS.get(key) === d;
  }

  function renderLevel() {
    DOORS = new Map();
    const O = W.get(LEVEL);
    SURF = W.surfaceOf(LEVEL);
    GEO = { hex: W.levelKind(LEVEL) === "hex", phase: O?.shape ? W.grid(O).phase : 0 };
    GRID = S.grid(GEO.hex, shifted);
    const items = levelItems();
    const others = otherItems();
    // bounds, with room around to paint (the other levels too: the grid stays put between them)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of [...items, ...others]) it.g.rows.forEach((r, y) => r.forEach((c, x) => {
      if (c === " ") return;
      x0 = Math.min(x0, it.ox + x); x1 = Math.max(x1, it.ox + x);
      y0 = Math.min(y0, it.oy + y); y1 = Math.max(y1, it.oy + y);
    }));
    // a cylinder or a sphere is drawn whole, unfolded (OWF 0.14)
    if (SURF) { if (x0 === Infinity) { y0 = 0; y1 = 7; } x0 = Math.min(x0, 0); x1 = Math.max(x1, SURF.width - 1); if (SURF.height) { y0 = Math.min(y0, 0); y1 = Math.max(y1, SURF.height - 1); } }
    if (x0 === Infinity) { x0 = 0; y0 = 0; x1 = 11; y1 = 7; }
    const M = 6;
    const old = { ...VIEW };
    VIEW = { minX: x0 - M, minY: y0 - M - (GEO.hex ? mod(y0 - M, 2) : 0), maxX: x1 + M, maxY: y1 + M };
    const rh = GEO.hex ? ROW_H : 1;
    // the grid fills the visible area
    const wantX = Math.ceil(canvas.clientWidth / U) - (VIEW.maxX - VIEW.minX + 2);
    if (wantX > 0) { VIEW.minX -= Math.floor(wantX / 2); VIEW.maxX += Math.ceil(wantX / 2); }
    const wantY = Math.ceil(canvas.clientHeight / (U * rh)) - (VIEW.maxY - VIEW.minY + 2);
    if (wantY > 0) { const up = Math.floor(wantY / 2); VIEW.minY -= up + (GEO.hex ? mod(up, 2) : 0); VIEW.maxY += Math.ceil(wantY / 2); }
    const Wpx = (VIEW.maxX - VIEW.minX + 1.5) * U, Hpx = ((VIEW.maxY - VIEW.minY + 1) * rh + (GEO.hex ? 0.3 : 0)) * U;
    svg.setAttribute("width", Wpx.toFixed(0));
    svg.setAttribute("height", Hpx.toFixed(0));
    svg.setAttribute("viewBox", `0 0 ${Wpx.toFixed(0)} ${Hpx.toFixed(0)}`);
    svg.classList.toggle("hex", GEO.hex);

    // the empty grid
    let grid = "";
    for (let y = VIEW.minY; y <= VIEW.maxY; y++) for (let x = VIEW.minX; x <= VIEW.maxX; x++) if (!SURF || W.onMap(LEVEL, x, y)) grid += poly(corners(x, y));
    const out = [`<path class="grid" d="${grid}"/>`];
    const walls = [], doors = [], marks = [], labels = [], groupAt = {};
    // the other levels: their floors and walls, faded, under this one
    if (!LV_ONLY) for (const { g, ox, oy } of others) {
      const cells = [], edges = [], across = sidesOf(g, ox, oy);
      g.rows.forEach((row, ly) => row.forEach((c, lx) => {
        if (c === " " || c === "#") return;
        const x = ox + lx, y = oy + ly;
        cells.push(poly(corners(x, y)));
        for (const d of DIRS()) {
          if (across(x, y, d) !== false) continue;
          const [a, b] = edgePts(x, y, d);
          edges.push(`M${px(a).join(" ")}L${px(b).join(" ")}`);
        }
      }));
      out.push(`<g class="other-level"><path class="c-floor" d="${cells.join("")}"/><path class="wall" d="${edges.join("")}"/></g>`);
    }
    for (const it of items) {
      const { loc, g, ox, oy } = it;
      const cls = it.owner ? "owner" : it.site ? "room site" : "room";
      const state = loc.id === ACTIVE ? " active" : loc.id === SEL ? " sel" : "";
      const fills = {}, across = sidesOf(g, ox, oy);
      let sx = 0, sy = 0, n = 0;
      g.rows.forEach((row, ly) => row.forEach((c, lx) => {
        if (c === " ") return;
        const x = ox + lx, y = oy + ly;
        const info = W.cellInfo(loc, c);
        const k = info.kind === "terrain" ? info.terrain : info.kind;
        (fills[k] ||= []).push(poly(corners(x, y)));
        if (c === "#") return;
        const [cx, cy] = centre(x, y);
        sx += cx; sy += cy; n++;
        const held = (info.ids || []).map((i) => W.get(i)).filter(Boolean);
        for (const d of DIRS()) {
          if (across(x, y, d) !== false) continue;
          const [a, b] = edgePts(x, y, d);
          // every door of the cell on this side is drawn; a side none of them is on is wall
          const doorsHere = held.filter((p) => p.type === "passage" && !FLOOR_NATURES.has(p.nature) && doorSide(loc, p.id, d));
          // two doors on one side share the edge, side by side
          doorsHere.forEach((p, i) => {
            const at = (u) => px([a[0] + (b[0] - a[0]) * (i + u) / doorsHere.length, a[1] + (b[1] - a[1]) * (i + u) / doorsHere.length]).join(" ");
            doors.push(`<path class="door${p.nature === "opening" ? " opening" : ""}" d="M${at(0)}L${at(1)}"/>`);
          });
          if (!doorsHere.length) walls.push(`M${px(a).join(" ")}L${px(b).join(" ")}`);
        }
        // what stands in the cell: each thing and each stair or trapdoor has its mark, side by side when they share it
        const marked = held.filter((o) => o.type !== "passage" || FLOOR_NATURES.has(o.nature));
        marked.forEach((o, i) => {
          const [X, Y] = px([cx, cy]);
          const shared = held.length > 1, mx = markX(Number(X), i, marked.length, U).toFixed(1);
          const floorP = o.type === "passage";
          const label = floorP ? (W.passageDir(o, loc.id) === "up" ? "↑" : "↓") : shared ? [...(W.nameOf(o) || c)][0].toUpperCase() : c;
          marks.push(`<g class="mk t-${esc(o.type || "x")}${defeated({ alive: W.value(o, "alive"), conscious: W.value(o, "conscious"), captured: W.value(o, "captured") }) || W.value(o, "taken") === true ? " off" : ""}${o.id === SEL ? " sel" : ""}" data-id="${esc(o.id)}"><circle cx="${mx}" cy="${Y}" r="${(U * (marked.length > 1 ? 0.22 : 0.32)).toFixed(1)}"/><text x="${mx}" y="${Y}" dy=".35em">${esc(label)}</text></g>`);
        });
      }));
      out.push(`<g class="${cls}${state}" data-loc="${esc(loc.id)}">${Object.entries(fills).map(([k, d]) => fillPaths(k, d.join(""), loc)).join("")}</g>`);
      out.push(`<path class="wall ${cls}${state}" d="${walls.splice(0).join("")}"/>`);
      if (n && !it.owner) {
        // an unnamed part of a group is not named on its own: its group is, once (§7.7)
        const group = !W.value(loc, "name") && W.isGroup(loc.parent) ? loc.parent : null;
        if (group && !state) (groupAt[group] ||= []).push({ x: sx / n, y: sy / n, n });
        else labels.push(roomLabel(W.nameOf(loc), sx / n, sy / n, n, state));
      }
    }
    // a group's name at the middle of its parts on this map, on the part nearest that middle
    for (const [gid, parts] of Object.entries(groupAt)) {
      const all = parts.reduce((a, p) => a + p.n, 0);
      const mx = parts.reduce((a, p) => a + p.x * p.n, 0) / all, my = parts.reduce((a, p) => a + p.y * p.n, 0) / all;
      const at = parts.reduce((b, p) => ((p.x - mx) ** 2 + (p.y - my) ** 2 < (b.x - mx) ** 2 + (b.y - my) ** 2 ? p : b), parts[0]);
      labels.push(roomLabel(W.nameOf(W.get(gid)), at.x, at.y, all, " group"));
    }
    out.push(...doors, ...marks, ...labels, `<path class="hover" d=""/>`);
    svg.innerHTML = out.join("");
    declutter();

    // keep what was under the pointer where it was, when the level grew or moved
    const sh = W.lastShift && W.lastShift.level === LEVEL ? W.lastShift : { dx: 0, dy: 0 };
    W.lastShift = null;
    if (STROKE && (sh.dx || sh.dy)) {
      STROKE.done = new Set([...STROKE.done].map((k) => { const [a, b] = k.split(",").map(Number); return `${a + sh.dx},${b + sh.dy}`; }));
      STROKE.start = [STROKE.start[0] + sh.dx, STROKE.start[1] + sh.dy];
    }
    if (old.maxX !== undefined && old.level === LEVEL) {
      canvas.scrollLeft += (old.minX - VIEW.minX + sh.dx) * U;
      canvas.scrollTop += (old.minY - VIEW.minY + sh.dy) * rh * U;
    } else if (old.level !== LEVEL) {
      // a new level: show its middle
      requestAnimationFrame(() => {
        canvas.scrollLeft = (svg.clientWidth - canvas.clientWidth) / 2;
        canvas.scrollTop = (svg.clientHeight - canvas.clientHeight) / 2;
      });
    }
    VIEW.level = LEVEL;

    // the bar above: where we are, what is painted
    const A = W.get(ACTIVE);
    const crumbs = W.ancestors(LEVEL).map((o) => `<button class="link" data-inside="${esc(o.id)}">${esc(W.nameOf(o))}</button>`).join(" › ");
    const choices = [paintsOwn(W.get(LEVEL)) ? W.get(LEVEL) : null, ...W.placed(LEVEL).filter((r) => (r.origin && (curLevel() === undefined || r.level === curLevel())) || !r.shape)].filter(Boolean);
    $(".levelbar").innerHTML = `<span class="crumbs">${crumbs}</span>
      <label class="active-pick">${esc(t("Drawing"))} <select data-active>${paintsOwn(W.get(LEVEL)) ? "" : `<option value="${esc(LEVEL)}"${ACTIVE === LEVEL ? " selected" : ""}>${esc(t("— a new room —"))}</option>`}${choices.map((r) => `<option value="${esc(r.id)}"${r.id === ACTIVE ? " selected" : ""}>${esc(W.nameOf(r))}${r.id === LEVEL ? ` (${esc(t("its own plan"))})` : r.shape ? "" : ` (${esc(t("not drawn yet"))})`}</option>`).join("")}</select></label>
      <button class="btn small" data-add-room="${esc(LEVEL)}">+ ${esc(t("Room here"))}</button>
      ${levelsBar()}
      <span class="quiet hint">${esc(hintText(A))}</span>`;
    const empty = !items.length;
    const eh = $(".empty-hint");
    eh.hidden = !empty;
    if (empty) eh.innerHTML = `${esc(t("Nothing drawn in {0} yet.", W.nameOf(W.get(LEVEL))))}<br>${esc(t(paintsOwn(W.get(LEVEL)) ? "Choose Paint and click the grid to draw its plan, or add a room inside it." : "Choose Paint and drag on the grid to draw a room."))}`;
  }

  /** the levels of the place drawn, top to bottom: the one shown is painted on (SPEC §8.6) */
  function levelsBar() {
    const ls = stackOf(LEVEL);
    if (!ls) return W.placed(LEVEL).some((r) => r.origin) ? `<button class="btn small" data-lv-add="${esc(LEVEL)}" title="${esc(t("Another floor of this place, above the rooms drawn"))}">+ ${esc(t("Level"))}</button>` : "";
    const k = curLevel();
    return `<span class="levels-pick" role="group" aria-label="${esc(t("Levels"))}">${esc(t("Levels"))}
      ${[...ls].reverse().map((l) => `<button class="btn small${l.key === k ? " on" : ""}" data-lv="${esc(l.key)}" aria-pressed="${l.key === k}">${esc(l.name)}</button>`).join("")}
      <button class="btn small" data-lv-add="${esc(LEVEL)}" title="${esc(t("A new level, on top"))}">+</button>
      <label class="quiet" title="${esc(t("Hide the rooms of the other levels"))}"><input type="checkbox" data-lv-only${LV_ONLY ? " checked" : ""}> ${esc(t("Only this level"))}</label></span>`;
  }
  /** adds a level to a place; one without levels first names the one its rooms are on */
  function addLevel(pid) {
    const first = !stackOf(pid);
    ask(t("New level in {0}", W.nameOf(W.get(pid))), `${first ? `<label class="f">${esc(t("The level of the rooms already drawn"))}<input name="first" required autocomplete="off" value="${esc(t("Ground floor"))}"></label>` : ""}
      <label class="f">${esc(t("The new level, above"))}<input name="name" required autocomplete="off" value="${esc(first ? t("Upper floor") : "")}"></label>`, (fd) => {
      let key;
      edit(() => { key = W.addLevel(pid, String(fd.get("name")).trim(), String(fd.get("first") || "").trim()); });
      if (!key) return;
      LVKEY.set(pid, key);
      LEVEL = pid;
      ACTIVE = pid;
      render();
    });
  }

  /** whether a place's own plan is painted: never the world's first place, unless it has one already */
  const paintsOwn = (loc) => !!loc && (loc.shape || loc.id !== W.root.id);
  function hintText(A) {
    const name = W.nameOf(A);
    if (TOOL === "paint" && !paintsOwn(A)) return t("Drag to draw a new room; you name it next.");
    if (TOOL === "passage") return PSTROKE ? t("Release to make the passage.") : t("Click or drag along a wall between two spaces for a door; in a room for stairs, a ladder, a trapdoor…");
    if (TOOL === "paint") return A && !A.shape && A.id !== LEVEL ? t("Click where {0} goes: its first cell places it.", name) : t("Click or drag to paint the cells of {0}.", name);
    if (TOOL === "thing") return t("Click a cell of {0}.", name);
    return t("Click a room or a thing to edit it.");
  }

  // ---------- the panel ----------

  function renderPanel() {
    const P = $(".panel");
    if (SEL === "world") { P.innerHTML = worldPanel(); return; }
    const o = W.get(SEL);
    if (!o) { P.innerHTML = `<p class="quiet">${esc(t("Select a place, a room or a thing."))}</p>`; return; }
    const head = `<div class="ph"><span class="type t-${esc(o.type)}">${esc(t(TYPE_LABEL[o.type] || o.type))}</span><h2>${esc(W.nameOf(o))}</h2><code title="${esc(t("Its id never changes: the play state and links use it."))}">${esc(o.id)}</code></div>`;
    const path = W.ancestors(o.parent).map((a) => `<button class="link" data-sel="${esc(a.id)}">${esc(W.nameOf(a))}</button>`).join(" › ");
    let body = "";
    if (o.from) body += `<p class="note">${esc(t("Made from the template “{0}”: what you leave empty comes from it.", W.nameOf(W.templateOf(o))))}</p>`;
    if (o.type === "location") body += locationTop(o);
    else if (o.type === "passage") body += passageTop(o);
    else body += thingTop(o);
    const fields = FIELDS[o.type];
    if (!fields) body += `<p class="note">${esc(t("This kind of object is edited outside the editor. It is kept as it is."))}</p>`;
    else {
      body += `<form class="fields" data-obj="${esc(o.id)}">${fields.map((f) => field(f, o, f.key)).join("")}
        <details class="more"><summary>${esc(t("More"))}</summary>${MORE.map((f) => field(f, o, f.key)).join("")}</details></form>`;
    }
    body += ruleSummary(o);
    body += `<div class="danger"><button class="btn danger-btn" data-delete="${esc(o.id)}">${esc(t("Delete"))}</button></div>`;
    P.innerHTML = (path ? `<nav class="path">${path}</nav>` : "") + head + body;
    P.querySelectorAll("textarea").forEach(grow);
  }
  /** what an object has of the structure of 0.19 that this editor shows and keeps but does not edit */
  function ruleSummary(o) {
    // a check that is only a skill and a DC is a field above, not structure
    const notes = ruleNotes(o);
    if (!notes.length) return "";
    const RULE_LABEL = { actions: "Actions", on: "Reactions (on)", knows: "Knows", may: "May", variants: "Variants", when: "When", if: "If", check: "Check", discovery: "Found with (a condition)", detect: "Spotted with (a condition)", disarm: "Disarmed with (a condition)", save: "Resisted with (a condition)", lock: "Lock (a condition)", then: "Then", fail: "Otherwise" };
    const items = notes.map((r) => `<li data-rule="${esc(r.key)}">${esc(t(RULE_LABEL[r.key]))}${r.n === null ? "" : ` (${r.n})`}</li>`).join("");
    return `<div class="rules" data-rules><p class="quiet small">${esc(t("This object has structure that is not edited here yet. It is kept as it is when you save:"))}</p><ul class="quiet small">${items}</ul></div>`;
  }
  function updatePanelHead() {
    const h = $(".panel .ph h2");
    const o = W.get(SEL);
    if (h && o) h.textContent = W.nameOf(o);
  }

  /** how a set of cells of one kind is drawn (openworld-map, as the viewer draws them): the floor,
   *  the place's ground under it (SPEC §7.6), then the cells' own terrain */
  function fillPaths(k, d, loc) {
    if (k === "solid") return `<path class="c-solid" d="${d}"/>`;
    const base = `<path class="c-${k === "thing" || k === "passage" ? k : "floor"}" d="${d}"/>`;
    const terrain = k === "floor" || k === "thing" || k === "passage" ? null : k;
    const ground = loc?.ground && (!terrain || terrain === "road" || terrain === "difficult") ? groundPaths(loc.ground, d, { kind: W.kind(loc.ground), asGround: true }) : [];
    return base + ground.join("") + (terrain ? groundPaths(terrain, d, { kind: W.kind(terrain) }).join("") : "");
  }
  /** the world's own kinds of ground (OWF 0.11, SPEC §7.6), in the world's panel */
  function kindsPanel() {
    const rows = Object.entries(W.ownKinds).map(([k, d]) => {
      const builtin = Object.hasOwn(BUILTIN_KINDS, k);
      const moves = `<select data-kind-prop="moves" aria-label="${esc(t("How it moves"))}">${(builtin ? ["", ...MOVES] : MOVES).map((m) => `<option value="${m}"${(d.moves || "") === m ? " selected" : ""}>${esc(m ? t(MOVES_LABEL[m]) : t("— default: {0}", t(MOVES_LABEL[BUILTIN_KINDS[k].moves])))}</option>`).join("")}</select>`;
      return `<div class="kind-row" data-kind="${esc(k)}">
        <div class="kind-line"><input data-kind-key value="${esc(k)}" aria-label="${esc(t("Key"))}" title="${esc(t("How places name it: lowercase letters, digits and hyphens"))}"${builtin ? " readonly" : ""}>
        <input data-kind-prop="name" value="${esc(d.name || "")}" placeholder="${esc(t("Name"))}" aria-label="${esc(t("Name"))}">
        <input type="color" data-kind-prop="color" value="${esc(HEX_COLOR.test(d.color || "") ? d.color : BUILTIN_KINDS[k]?.color || "#888888")}" aria-label="${esc(t("Colour"))}" title="${esc(t("Colour on maps"))}">
        <button class="btn small" data-kind-del="${esc(k)}" title="${esc(t("Remove this kind"))}">×</button></div>
        <div class="kind-line">${moves}</div>
        <textarea data-kind-prop="notes" rows="2" placeholder="${esc(t("DM notes: its rules in your game"))}">${esc(d.notes || "")}</textarea>
      </div>`;
    }).join("");
    return `<h3>${esc(t("Kinds of ground"))}</h3>
      <p class="quiet small">${esc(t("Ground of your own, beyond forest, marsh, hills… (SPEC §7.6): an ice shelf, a lava field. Each moves in one of five ways; places use it as their ground, and it is a brush on plans."))}</p>
      <div class="kinds">${rows}</div>
      <p><button class="btn small" data-kind-add>+ ${esc(t("Kind of ground"))}</button></p>`;
  }
  function editKind(el) {
    const key = el.closest("[data-kind]").dataset.kind;
    if (el.matches("[data-kind-key]")) {
      const to = el.value.trim().toLowerCase();
      if (to === key) return;
      return edit(() => W.renameKind(key, to));
    }
    const prop = el.dataset.kindProp, v = el.value.trim();
    edit(() => {
      const d = W.info.kinds[key];
      if (v) d[prop] = v; else delete d[prop];
    }, { panel: prop !== "notes" && prop !== "name" });
  }
  function worldPanel() {
    const fields = WORLD_FIELDS.map((f) => field(f, W.info, f.key)).join("");
    const counts = {};
    for (const o of W.doc.objects) counts[o.type] = (counts[o.type] || 0) + 1;
    return `<div class="ph"><span class="type">${esc(t("World"))}</span><h2>${esc(W.info.title || "")}</h2></div>
      ${gameNote()}
      <form class="fields" data-obj="world">${fields}</form>
      ${kindsPanel()}
      <p class="quiet small">${esc(t("Format version {0}.", W.doc.version))} ${Object.entries(counts).map(([k, n]) => `${n} ${esc(t(TYPE_LABEL[k] || k))}`).join(" · ")}</p>`;
  }

  function locationTop(o) {
    const rooms = W.rooms(o.id);
    const things = W.children(o.id).filter((c) => c.type !== "location");
    const passages = W.passagesOf(o.id);
    let h = `<div class="row-actions">`;
    if (o.id !== LEVEL && rooms.length) h += `<button class="btn small" data-inside="${esc(o.id)}">${esc(t("Open inside"))}</button>`;
    h += `<button class="btn small" data-add-room="${esc(o.id)}">+ ${esc(t("Room inside"))}</button>`;
    if (o !== W.root) {
      h += `<button class="btn small" data-reparent="${esc(o.id)}" title="${esc(t("Put it under another place"))}">${esc(t("Move to…"))}</button>`;
      h += `<button class="btn small" data-wrap="${esc(o.id)}" title="${esc(t("Make a new place around it, such as the building around a flat"))}">${esc(t("Put inside a new place…"))}</button>`;
    }
    if (o.origin) {
      h += `<span class="move" title="${esc(t("Move it on its parent's plan"))}">${esc(t("Move"))}
        <button class="btn small" data-move="-1,0" aria-label="${esc(t("left"))}">←</button><button class="btn small" data-move="0,-1" aria-label="${esc(t("up"))}">↑</button><button class="btn small" data-move="0,1" aria-label="${esc(t("down"))}">↓</button><button class="btn small" data-move="1,0" aria-label="${esc(t("right"))}">→</button></span>`;
    }
    h += `</div>`;
    const same = W.sameName(W.nameOf(o), o.id);
    if (o.name && same.length) h += `<p class="warn">${esc(t("Another place has this name: {0}.", same.map((x) => W.ancestors(x.id).map((a) => W.nameOf(a)).join(" › ")).join("; ")))}</p>`;
    if (stackOf(o.id)) {
      const ls = stackOf(o.id);
      h += `<h3>${esc(t("Levels"))}</h3><ul class="list levels-list">${[...ls].reverse().map((l, i) => {
        const n = W.placed(o.id).filter((r) => r.origin && r.level === l.key).length;
        return `<li><input data-lv-name="${esc(l.key)}" data-place="${esc(o.id)}" value="${esc(l.name)}" aria-label="${esc(t("Name"))}">
          <button class="btn small" data-lv-move="1" data-key="${esc(l.key)}" data-place="${esc(o.id)}" aria-label="${esc(t("up"))}"${i === 0 ? " disabled" : ""}>↑</button><button class="btn small" data-lv-move="-1" data-key="${esc(l.key)}" data-place="${esc(o.id)}" aria-label="${esc(t("down"))}"${i === ls.length - 1 ? " disabled" : ""}>↓</button>
          ${n ? `<small class="quiet">${esc(t(n === 1 ? "{0} room" : "{0} rooms", n))}</small>` : `<button class="btn small" data-lv-del="${esc(l.key)}" data-place="${esc(o.id)}">${esc(t("Remove"))}</button>`}</li>`;
      }).join("")}</ul><button class="btn small" data-lv-add="${esc(o.id)}">+ ${esc(t("Level"))}</button>`;
    }
    if (rooms.length) h += `<h3>${esc(t("Rooms"))}</h3><ul class="list">${rooms.map((r) => `<li><button class="link" data-sel="${esc(r.id)}">${esc(W.nameOf(r))}</button></li>`).join("")}</ul>`;
    h += `<h3>${esc(t("In it"))}</h3>${thingList(things)}${addInside(o)}`;
    h += `<h3>${esc(t("Passages"))}</h3>`;
    h += passages.length ? `<ul class="list">${passages.map((p) => {
      const other = W.get(p.a === o.id ? p.b : p.a);
      return `<li><button class="link" data-sel="${esc(p.id)}">${esc(p.name || p.nature || t("passage"))}</button> → ${other ? `<button class="link" data-sel="${esc(other.id)}">${esc(W.nameOf(other))}</button>` : esc(p.a === o.id ? p.b : p.a)}${W.placements(p.id).some((pl) => pl.loc.id === o.id) ? "" : ` <small class="quiet">${esc(t("not on the plan"))}</small>`}</li>`;
    }).join("")}</ul>` : `<p class="quiet small">${esc(t("None yet. Use the Passage tool on a wall or a cell."))}</p>`;
    return h;
  }
  function thingList(things) {
    if (!things.length) return `<p class="quiet small">${esc(t("Nothing yet."))}</p>`;
    return `<ul class="list">${things.map((c) => `<li><span class="dot t-${esc(c.type)}"></span><button class="link" data-sel="${esc(c.id)}">${esc(W.nameOf(c))}</button> <small class="quiet">${esc(t(TYPE_LABEL[c.type] || c.type))}</small></li>`).join("")}</ul>`;
  }
  function addInside(o) {
    const types = INSIDE[o.type];
    if (!types?.length) return "";
    return `<div class="add-inside"><select data-add-type>${types.map((k) => `<option value="${k}">${esc(t(TYPE_LABEL[k]))}</option>`).join("")}</select><button class="btn small" data-add-thing="${esc(o.id)}">+ ${esc(t("Add"))}</button></div>`;
  }
  function thingTop(o) {
    const pl = W.placements(o.id);
    const place = W.placeOf(o.id);
    let h = `<div class="row-actions">`;
    const creature = o.type === "mob" || o.type === "npc";
    if (creature && !o.parent) {
      if (W.isGame) return `<p class="note">${esc(t("Whereabouts unknown: it is not drawn, nor in any place."))}</p>${thingKids(o)}`;
      const list = W.doc.objects.filter((l) => l.type === "location" && !l.template);
      const path = (l) => W.ancestors(l.id).map((a) => W.nameOf(a)).join(" › ");
      return `<p class="note">${esc(t("It has no place: a creature needs one in a world as prepared."))}</p>
        <div class="row-actions"><label class="f">${esc(t("Put it in"))}<select data-give-place-in>${list.map((l) => `<option value="${esc(l.id)}">${esc(path(l))}</option>`).join("")}</select></label>
        <button class="btn small" data-give-place="${esc(o.id)}">${esc(t("Give it a place"))}</button></div>${thingKids(o)}`;
    }
    if (pl.length) h += `<span class="quiet small">${esc(t("On the plan of {0}.", pl.map((p) => W.nameOf(p.loc)).join(", ")))}</span><button class="btn small" data-unplace="${esc(o.id)}">${esc(t("Take it off the plan"))}</button>`;
    else if (place) h += `<span class="quiet small">${esc(t("Not on the plan."))}</span><button class="btn small" data-place="${esc(o.id)}">${esc(t("Put it on the plan"))}</button>`;
    return h + `</div>` + thingKids(o);
  }
  function thingKids(o) {
    const kids = W.children(o.id);
    return INSIDE[o.type] || kids.length ? `<h3>${esc(o.type === "mob" ? t("What they carry") : t("Inside"))}</h3>${thingList(kids)}${addInside(o)}` : "";
  }
  function passageTop(p) {
    let h = `<p class="ends">${["a", "b"].map((e) => {
      const L = W.get(p[e]);
      return L ? `<button class="link" data-sel="${esc(L.id)}">${esc(W.nameOf(L))}</button>` : `<code>${esc(p[e])}</code>`;
    }).join(` <span aria-hidden="true">${p.flow === "a-to-b" ? "→" : p.flow === "b-to-a" ? "←" : "↔"}</span> `)}</p>`;
    for (const e of ["a", "b"]) {
      const L = W.get(p[e]);
      const side = p[e === "a" ? "side_a" : "side_b"];
      if (L?.shape && !side?.direction && !W.derives(p, e)) h += `<p class="warn">${esc(t("From {0}, its plan does not show which way this passage leaves: choose a direction below.", W.nameOf(L)))}</p>`;
    }
    const pl = W.placements(p.id);
    h += `<div class="row-actions">`;
    for (const e of ["a", "b"]) {
      const L = W.get(p[e]);
      if (!L) continue;
      if (pl.some((x) => x.loc.id === L.id)) h += `<button class="btn small" data-unplace-at="${esc(L.id)}">${esc(t("Take it off the plan of {0}", W.nameOf(L)))}</button>`;
      else h += `<button class="btn small" data-place-at="${esc(L.id)}">${esc(t("Put it on the plan of {0}", W.nameOf(L)))}</button>`;
    }
    return h + `</div>`;
  }

  // ---------- form fields ----------

  const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  function setPath(obj, path, value) {
    const keys = path.split(".");
    const chain = [obj];
    let o = obj;
    for (const k of keys.slice(0, -1)) {
      if (o[k] == null) o[k] = /^\d+$/.test(keys[keys.indexOf(k) + 1] || "") ? [] : {};
      o = o[k];
      chain.push(o);
    }
    const last = keys[keys.length - 1];
    const empty = value === undefined || value === "" || (Array.isArray(value) && !value.length) || (value && typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length);
    if (empty) delete o[last]; else o[last] = value;
    // an object left empty goes too (a side, the coins), but never an entry of a list
    for (let i = chain.length - 1; i > 0; i--) {
      const c = chain[i];
      if (Array.isArray(c) || Object.keys(c).length) break;
      const parent = chain[i - 1];
      if (Array.isArray(parent)) break;
      delete parent[keys[i - 1]];
    }
  }

  function field(f, o, path) {
    if (f.when && !f.when((k) => W.value(o, k))) return "";
    const v = getPath(o, path);
    const tpl = W.templateOf(o);
    const tv = tpl ? getPath(tpl, path) : undefined;
    const label = t(W.isGame && f.now ? f.now : f.label).replace("{a}", W.nameOf(W.get(o.a))).replace("{b}", W.nameOf(W.get(o.b)));
    const id = `owe-f-${path.replace(/\W/g, "-")}`;
    const ph = (x) => (x !== undefined ? ` placeholder="${esc(typeof x === "object" ? checkText(x) : x)}"` : f.hint ? ` placeholder="${esc(t(f.hint))}"` : "");
    const attrs = `id="${id}" data-path="${esc(path)}" data-type="${f.type}"`;
    const wrap = (inner, cls = "") => `<div class="f ${cls}"><label for="${id}">${esc(label)}</label>${inner}</div>`;
    switch (f.type) {
      case "text": case "nature": {
        const list = f.type === "nature" ? NATURES : f.list;
        const dl = list ? `<datalist id="${id}-l">${list.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>` : "";
        return wrap(`<input ${attrs} value="${esc(v ?? "")}"${ph(tv)}${list ? ` list="${id}-l"` : ""}>${dl}`);
      }
      case "md":
        return wrap(`<textarea ${attrs} rows="2"${ph(tv)}>${esc(v ?? "")}</textarea>`, "wide");
      case "int":
        return wrap(`<input type="number" min="0" step="1" ${attrs} value="${esc(v ?? "")}"${ph(tv)}>`);
      case "check":
        // a condition (SPEC §10.12) is shown, not typed over: with no path, nothing can change it
        if (isCondition(v)) return wrap(`<input id="${id}" value="${esc(t("condition, not edited here"))}" readonly disabled>`);
        return wrap(`<input ${attrs} value="${esc(checkText(v))}"${tv !== undefined ? ph(tv) : ` placeholder="${esc(t("Skill DC, e.g. Perception 15, or any text"))}"`}>`);
      case "list":
        return wrap(`<input ${attrs} value="${esc((v || []).join(", "))}"${ph(tv?.join?.(", "))}>`);
      case "enum": {
        let def = tv ?? f.def;
        if (path === "closure") def = ["door", "gate", "trapdoor"].includes(W.value(o, "nature")) ? "closed" : "open";
        const options = f.options === "kinds" ? ["", ...GROUND_KINDS, ...Object.keys(W.ownKinds).filter((k) => !Object.hasOwn(BUILTIN_KINDS, k))] : f.options;
        const opts = options.map((k) => {
          const text = k === "" ? (def !== undefined ? t("— default: {0}", optLabel(f, def, o)) : "—") : optLabel(f, k, o);
          return `<option value="${esc(k)}"${(v ?? "") === k ? " selected" : ""}>${esc(text)}</option>`;
        }).join("");
        return wrap(`<select ${attrs}>${opts}</select>`);
      }
      case "bool": {
        // an inherited attribute (bounded, OWF 0.10) defaults to its nearest ancestor's value
        let def = f.def;
        if (f.inherit) for (let p = W.get(o.parent), n = 0; p && n < 100; p = W.get(p.parent), n++) if (p[path] !== undefined) { def = p[path]; break; }
        const cur = v ?? tv ?? def;
        return `<div class="f check"><label${f.hint ? ` title="${esc(t(f.hint))}"` : ""}><input type="checkbox" ${attrs} data-def="${def}"${cur ? " checked" : ""}> ${esc(label)}</label></div>`;
      }
      case "coins":
        return wrap(`<span class="coins">${["pp", "gp", "ep", "sp", "cp"].map((c) => `<label>${c} <input type="number" min="0" data-path="${esc(`${path}.${c}`)}" data-type="int" value="${esc(v?.[c] ?? "")}"></label>`).join("")}</span>`, "wide");
      case "grid": {
        const inh = o === W.info ? null : W.inherited(W.get(o.parent), "grid");
        return wrap(`<span class="pair"><input type="number" min="0" step="any" data-path="${esc(path)}.size" data-type="num" data-whole="${esc(path)}" value="${esc(v?.size ?? "")}"${inh ? ` placeholder="${esc(inh.size)}"` : ""} aria-label="${esc(t("size"))}">
          <input data-path="${esc(path)}.unit" data-type="text" data-whole="${esc(path)}" value="${esc(v?.unit ?? "")}"${inh ? ` placeholder="${esc(inh.unit)}"` : ` placeholder="ft"`} aria-label="${esc(t("unit"))}" list="owe-units"><datalist id="owe-units"><option value="ft"><option value="m"><option value="mi"><option value="km"></datalist></span>`);
      }
      case "orientation": {
        const inh = o === W.info ? "n" : W.up(W.get(o.parent));
        return wrap(`<select data-path="${esc(path)}.up" data-type="text" id="${id}"><option value="">${esc(t("— default: {0}", t(inh)))}</option>${["n", "e", "s", "w"].map((k) => `<option value="${k}"${v?.up === k ? " selected" : ""}>${esc(t(k))}</option>`).join("")}</select>`);
      }
      case "surface": {
        // only a map of hexes can; a place drawn on another map with a plan of its own has none to join up (§8.10)
        if (o.type !== "location" || W.isGroup(o) || (!v && ((o.shape && o.origin) || W.levelKind(o.id) !== "hex"))) return "";
        const sf = W.surfaceOf(o.id), ball = v?.form === "sphere", off = W.offMap(o.id);
        const size = v ? `<input type="number" data-surface-size min="${ball ? 1 : 3}" max="${ball ? 100 : 1000}" step="1" value="${esc((ball ? v.divisions : v.width) ?? "")}" aria-label="${esc(t(ball ? "divisions" : "cells round"))}"> <span class="quiet small">${esc(t(ball ? "divisions" : "cells round"))}</span>` : "";
        const note = ball && sf ? t("{0} cells, 12 of them pentagons. It is drawn here unfolded.", 10 * sf.divisions ** 2 + 2) : sf ? t("Its right side joins its left one.") : "";
        return wrap(`<span class="pair"><select id="${id}" data-surface>${["", "cylinder", "sphere"].map((k) => `<option value="${k}"${(v?.form ?? "") === k ? " selected" : ""}>${esc(t(k ? (k === "sphere" ? "a sphere" : "a cylinder") : "— a flat map"))}</option>`).join("")}</select>${size}</span>
          ${note ? `<p class="quiet small">${esc(note)}</p>` : ""}${off.length ? `<p class="quiet small">${esc(t("Not all on this map: {0}.", off.map((c) => W.nameOf(c)).slice(0, 5).join(", ")))}</p>` : ""}`);
      }
      case "day": {
        // OWF 0.17: when the day begins and ends; what is left empty is the default, shown as the placeholder
        const bad = dayFrom(v, v?.dawn, v?.dusk);
        return `<div class="f wide day" data-day><label for="${id}-d">${esc(label)}</label>
          <span class="pair"><input id="${id}-d" data-day-dawn value="${esc(v?.dawn ?? "")}" placeholder="${DAWN}" inputmode="numeric" aria-label="${esc(t("Dawn"))}"${bad.dawn ? ` class="bad" title="${esc(t(bad.dawn))}"` : ""}>
          <span class="quiet small">${esc(t("dawn"))}</span>
          <input data-day-dusk value="${esc(v?.dusk ?? "")}" placeholder="${DUSK}" inputmode="numeric" aria-label="${esc(t("Dusk"))}"${bad.dusk ? ` class="bad" title="${esc(t(bad.dusk))}"` : ""}>
          <span class="quiet small">${esc(t("dusk"))}</span></span>
          <p class="quiet small" data-day-note>${esc(t("Times of day, 24 hours: “06:00”. Night is from dusk to the next dawn."))}</p></div>`;
      }
      case "used": {
        const entries = W.value(o, "entries") || [];
        const used = new Set(Array.isArray(v) ? v : []);
        const boxes = entries.map((e, i) => `<label class="chk"><input type="checkbox" data-used="${i}" data-path="${esc(path)}"${used.has(i) ? " checked" : ""}> ${esc(String(e?.range ?? i + 1))}${e?.text ? ` · ${esc(String(e.text).slice(0, 40))}` : ""}</label>`).join("");
        return wrap(`<span class="used" id="${id}">${boxes || `<span class="quiet small">${esc(t("No entries yet."))}</span>`}</span>`, "wide");
      }
      case "json":
        return wrap(`<textarea ${attrs} rows="2" class="mono"${ph(tv !== undefined ? JSON.stringify(tv) : undefined)}>${esc(v !== undefined ? JSON.stringify(v, null, 1) : "")}</textarea>`, "wide");
      case "entry": {
        // a place within this one; empty: the end of the passage from where the party is, else the first way in
        const cands = W.doc.objects.filter((x) => x.type === "location" && !x.template && x.id !== o.id && W.within(x.id, o.id));
        if (!cands.length) return "";
        return wrap(`<select ${attrs}><option value="">${esc(t("— the way in"))}</option>${cands.map((c) => `<option value="${esc(c.id)}"${v === c.id ? " selected" : ""}>${esc(W.ancestors(c.id).filter((a) => a.id !== o.id && W.within(a.id, o.id)).map((a) => W.nameOf(a)).join(" › "))}</option>`).join("")}</select>`);
      }
      case "ids": {
        const cands = W.doc.objects.filter((x) => f.of.includes(x.type) && !x.template);
        const chips = (v || []).map((id2) => `<span class="chip">${esc(W.nameOf(W.get(id2)) || id2)}<button type="button" data-id-del="${esc(path)}" data-val="${esc(id2)}" aria-label="${esc(t("Remove"))}">×</button></span>`).join("");
        const left = cands.filter((c) => !(v || []).includes(c.id));
        const isKey = path === "key";
        const none = !cands.length ? `<span class="quiet small">${esc(t(isKey ? "No loot or document yet. A key is loot." : "Nothing to choose yet."))}</span>` : "";
        return wrap(`<span class="chips">${chips}<select data-id-add="${esc(path)}"><option value="">${esc(t("+ add…"))}</option>${left.map((c) => `<option value="${esc(c.id)}">${esc(W.nameOf(c))}</option>`).join("")}${isKey ? `<option value="__new">${esc(t("+ New key…"))}</option>` : ""}</select>${none}</span>`, "wide");
      }
      case "side":
        return `<fieldset class="side"><legend>${esc(label)}</legend>${SIDE.map((sf) => field(sf, o, `${path}.${sf.key}`)).join("")}</fieldset>`;
      case "travel": {
        // OWF 0.15: one roll per `hours` of travel, `chance` of an encounter (a table without it: always); the
        // template's whole `travel` is what the fields show until the table has one of its own, and the first
        // change copies it all (an own `travel` replaces the template's)
        const own = v && typeof v === "object" ? v : undefined, from = !own && tv && typeof tv === "object" ? tv : undefined, cur = own || from;
        const hv = cur?.hours, cv = cur?.chance;
        const hBad = cur && cur.hours !== undefined && parseTravelHours(hv) === null, cBad = cur && cur.chance !== undefined && parseTravelChance(cv) === null;
        const hph = "4", cph = t("1 in 6; empty: always");
        const lh = t("Hours of travel between rolls"), lc = t("Chance of an encounter");
        return `<div class="f wide travel" data-travel data-path="${esc(path)}"><label for="${id}-h">${esc(lh)}</label>
          <span class="pair"><input id="${id}-h" data-travel-hours inputmode="decimal" value="${esc(hv ?? "")}" placeholder="${esc(hph)}"${hBad ? ` class="bad" title="${esc(t("Hours of travel are a number above 0: 4, 0.5…"))}"` : ""}>
          <label for="${id}-c" class="quiet small">${esc(lc)}</label><input id="${id}-c" data-travel-chance value="${esc(cv ?? "")}" placeholder="${esc(cph)}" aria-label="${esc(lc)}"${cBad ? ` class="bad" title="${esc(t("A chance is written “1 in 6”: two whole numbers, the first at least 1 and at most the second."))}"` : ""}></span>
          <p class="quiet small" data-travel-note>${esc(from ? t("From the template: changing anything here copies all of its travel to this table.") : "")}</p></div>`;
      }
      case "light": {
        // OWF 0.15: how lit the place is; empty: that of the nearest place above that says one (§7.8).
        // From 0.19 it may be `{ day?, night? }`: the halves are shown beside the choice, each empty one
        // coming from above on its own
        let def = "—";
        const via = tv ?? undefined;
        if (via !== undefined) def = t("— {0}, from the template", lightText(via));
        else {
          let from = null;
          for (let p = W.get(o.parent), n = 0; p && n < 100 && !from; p = W.get(p.parent), n++) if (W.value(p, "light") !== undefined) from = p;
          def = from ? t("— {0}, from {1}", lightText(W.value(from, "light")), W.nameOf(from)) : t("— not said here, nor above");
        }
        const split = isHalves(v);
        // a value this editor does not know is shown as an option of its own, and kept
        const known = typeof v === "string" && !LIGHTS.includes(v);
        const opts = ["", ...LIGHTS, SPLIT, ...(known ? [v] : [])].map((k) => `<option value="${esc(k)}"${(split ? SPLIT : v ?? "") === k ? " selected" : ""}>${esc(k === SPLIT ? t("day and night apart…") : k ? t(lightLabel(LIGHT_LABEL, k)) : def)}</option>`).join("");
        const half = (h) => {
          const hv = v[h], list = ["", "bright", "dim", "dark", ...(typeof hv === "string" && !["bright", "dim", "dark"].includes(hv) ? [hv] : [])];
          return `<label class="quiet small">${esc(t(h === "day" ? "By day" : "By night"))}<select data-light-half="${h}">${list.map((k) => `<option value="${esc(k)}"${(hv ?? "") === k ? " selected" : ""}>${esc(k ? t(lightLabel(LIGHT_LABEL, k)) : t("— as above"))}</option>`).join("")}</select></label>`;
        };
        return wrap(`<select ${attrs}>${opts}</select>${split ? `<span class="pair" data-light-halves>${half("day")}${half("night")}</span>` : ""}`);
      }
      case "lightsource": {
        // OWF 0.15 (§10.11): kept small until the object gives light; the template's `light` shows as it is
        // and is copied whole by the first change, since an own `light` replaces it
        const own = v && typeof v === "object" ? v : undefined, inh = !own && tv && typeof tv === "object" ? tv : undefined, cur = own || inh;
        const st = cur ? lightState(cur) : { source: "", unit: "ft", lit: true, fixed: false };
        const errs = cur ? lightFrom(cur, st).errors : {};
        const bad = (k) => (errs[k] ? ` class="bad" title="${esc(t(...errs[k]))}"` : "");
        const kinds = ["", ...Object.keys(LIGHT_SOURCES), "other", ...(st.source && st.source !== "other" && !isSource(st.source) ? [st.source] : [])];
        const usual = usualReaches(st.source, st.unit);
        const ph = (i) => ` placeholder="${esc(usual ? usual[i] : "0")}"`;
        let place = false;
        for (let p = W.get(o.parent), n = 0; p && n < 100 && !place; p = W.get(p.parent), n++) place = W.value(p, "light") !== undefined;
        return `<div class="f wide lightsrc" data-lightsrc data-path="${esc(path)}"><label for="${id}">${esc(label)}</label>
          <select id="${id}" data-light-source>${kinds.map((k) => `<option value="${esc(k)}"${st.source === k ? " selected" : ""}>${esc(t(k ? lightLabel(LIGHT_SOURCE_LABEL, k) : "none"))}</option>`).join("")}</select>
          <div class="lightbox" data-light-box${cur ? "" : " hidden"}>
            <span class="pair"><label class="quiet small">${esc(t("Bright to"))}<input data-light-bright inputmode="decimal" value="${esc(st.bright)}"${ph(0)}${bad("bright")}></label>
            <label class="quiet small">${esc(t("Dim to"))}<input data-light-dim inputmode="decimal" value="${esc(st.dim)}"${ph(1)}${bad("dim")}></label>
            <label class="quiet small">${esc(t("unit"))}<select data-light-unit>${["ft", "m", ...(st.unit !== "ft" && st.unit !== "m" ? [st.unit] : [])].map((u) => `<option value="${esc(u)}"${st.unit === u ? " selected" : ""}>${esc(u)}</option>`).join("")}</select></label></span>
            <label class="chk"><input type="checkbox" data-light-lit${st.lit ? " checked" : ""}> ${esc(t(W.isGame ? "Lit now" : "Lit at the start"))}</label>
            <label class="chk"><input type="checkbox" data-light-fixed${st.fixed ? " checked" : ""}> ${esc(t("Cannot be lit or put out"))}</label>
            <p class="quiet small" data-light-inh>${inh ? esc(t("From the template: changing anything here copies all of its light to this one.")) : ""}</p>
            <p class="quiet small" data-light-note></p>
            ${place ? "" : `<p class="quiet small" data-light-place>${esc(t("No light is said for this place, nor above it: this source’s light will not show until the place says how lit it is."))}</p>`}
          </div></div>`;
      }
      case "entries": {
        const rows = (v || []).map((e, i) => `<tr>${f.cols.map((c) => `<td>${cell(c, e, `${path}.${i}.${c.key}`)}</td>`).join("")}<td><button type="button" class="x" data-row-del="${esc(path)}" data-i="${i}" aria-label="${esc(t("Remove"))}">×</button></td></tr>`).join("");
        const shown = !v && tv ? `<p class="quiet small">${esc(t("From the template: {0}", tv.map((e) => e.name || e.text || "").join(", ")))}</p>` : "";
        return `<div class="f wide"><label>${esc(label)}</label>${shown}<table class="entries"><thead><tr>${f.cols.map((c) => `<th>${esc(t(c.label))}</th>`).join("")}<th></th></tr></thead><tbody>${rows}</tbody></table><button type="button" class="btn small" data-row-add="${esc(path)}">+ ${esc(t("Add a line"))}</button></div>`;
      }
    }
    return "";
  }
  const LIGHT_LABEL = { bright: "bright", dim: "dim", dark: "dark", daylight: "daylight (bright by day, dark by night)" };
  const LIGHT_SOURCE_LABEL = { candle: "candle", torch: "torch", lamp: "lamp", lantern: "lantern", brazier: "brazier", fireplace: "fireplace", campfire: "campfire", other: "other" };
  /** the text of a value from the world, or the value itself when this editor has no word for it */
  const SPLIT = "__split";
  /** a `light` in words: a level, or its two halves */
  const lightText = (v) => (isHalves(v) ? t("by day {0}, by night {1}", v.day === undefined ? t("as above") : t(lightLabel(LIGHT_LABEL, v.day)), v.night === undefined ? t("as above") : t(lightLabel(LIGHT_LABEL, v.night))) : t(lightLabel(LIGHT_LABEL, v)));
  const lightLabel = (labels, k) => (typeof k === "string" && Object.hasOwn(labels, k) ? labels[k] : String(k));
  /** the values the fields of a light source show, from a `light` */
  const lightState = (L) => ({ source: L.source !== undefined ? String(L.source) : "other", bright: L.bright ?? "", dim: L.dim ?? "", unit: typeof L.unit === "string" && L.unit ? L.unit : "ft", lit: L.lit !== false, fixed: L.fixed === true });
  function cell(c, e, path) {
    const v = e?.[c.key];
    const style = c.width ? ` style="width:${c.width}em"` : "";
    if (c.type === "int") return `<input type="number" min="1" data-path="${esc(path)}" data-type="int" value="${esc(v ?? "")}"${style}>`;
    if (c.type === "enum") return `<select data-path="${esc(path)}" data-type="text">${c.options.map((k) => `<option value="${k}"${(v ?? "") === k ? " selected" : ""}>${esc(k ? t(k) : "—")}</option>`).join("")}</select>`;
    if (c.type === "id") {
      const cands = W.doc.objects.filter((x) => c.of.includes(x.type));
      return `<select data-path="${esc(path)}" data-type="text"><option value="">—</option>${cands.map((x) => `<option value="${esc(x.id)}"${x.id === v ? " selected" : ""}>${esc(W.nameOf(x))}${x.template ? ` (${esc(t("template"))})` : ""}</option>`).join("")}</select>`;
    }
    const range = c.key === "range" && typeof v === "number";
    return `<input data-path="${esc(path)}" data-type="${range ? "range" : c.key === "range" ? "range" : "text"}" value="${esc(v ?? "")}"${c.hint ? ` placeholder="${esc(c.hint)}"` : ""}${style}>`;
  }
  function optLabel(f, k, o) {
    if (f.options === "kinds" && W.ownKinds[k]?.name) return W.ownKinds[k].name;
    const l = f.labels?.[k];
    if (!l) return t(k);
    return t(l).replace("{a}", W.nameOf(W.get(o.a))).replace("{b}", W.nameOf(W.get(o.b)));
  }
  function coerce(el) {
    const v = el.type === "checkbox" ? el.checked : el.value;
    switch (el.dataset.type) {
      case "int": return v === "" ? undefined : Math.max(0, Math.round(Number(v)));
      case "num": return v === "" ? undefined : Number(v);
      case "range": return v === "" ? undefined : /^\d+$/.test(v.trim()) ? Number(v) : v.trim();
      case "check": return parseCheck(v);
      case "list": return v.split(",").map((s) => s.trim()).filter(Boolean);
      case "bool": return v === (el.dataset.def === "true") ? undefined : v;
      case "json": {
        if (!v.trim()) return undefined;
        const j = JSON.parse(v);
        if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(t("Game-system data is an object: { \"namespace\": { … } }"));
        return j;
      }
      case "md": return v.trimEnd() || undefined;
      default: return v.trim() || undefined;
    }
  }
  /** the fields of a light source: written together (SPEC §10.11), or marked and not written */
  function editLight(el) {
    const box = el.closest("[data-lightsrc]"), o = formObj(el);
    if (!box || !o) return;
    const q = (s) => box.querySelector(s);
    const st = { source: q("[data-light-source]").value, bright: q("[data-light-bright]").value, dim: q("[data-light-dim]").value, unit: q("[data-light-unit]").value, lit: q("[data-light-lit]").checked, fixed: q("[data-light-fixed]").checked };
    const tpl = W.templateOf(o), base = o.light ?? tpl?.light;
    q("[data-light-box]").hidden = !st.source;
    // the usual reaches of the kind, as placeholders
    const usual = usualReaches(st.source, st.unit);
    q("[data-light-bright]").placeholder = usual ? usual[0] : "0";
    q("[data-light-dim]").placeholder = usual ? usual[1] : "0";
    const r = lightFrom(base, st);
    for (const [input, key] of [[q("[data-light-bright]"), "bright"], [q("[data-light-dim]"), "dim"]]) {
      input.classList.toggle("bad", Boolean(r.errors[key]));
      if (r.errors[key]) input.title = t(...r.errors[key]); else input.removeAttribute("title");
    }
    const bad = r.errors.bright || r.errors.dim;
    const why = [...new Set(["bright", "dim"].filter((k) => r.errors[k]).map((k) => t(...r.errors[k])))].join(" ");
    q("[data-light-note]").textContent = r.pending ? t("“Other” needs at least one reach: bright or dim.") : bad ? `${why} ${t("Nothing is written until it is corrected.")}` : "";
    if (r.pending || bad) return;
    // no light of its own: nothing to remove, and with a template behind, its light shows again
    if (!st.source && o.light === undefined) { if (tpl?.light) render({ panel: true }); return; }
    if (JSON.stringify(r.light) === JSON.stringify(o.light)) return;
    edit(() => setPath(o, "light", r.light), { panel: !st.source });
    const inh = q("[data-light-inh]");
    if (inh) inh.textContent = "";
  }
  /** the two fields of the world's `day`: written together (SPEC §5.2), or marked and not written */
  function editDay(el) {
    const box = el.closest("[data-day]");
    if (!box) return;
    const dEl = box.querySelector("[data-day-dawn]"), uEl = box.querySelector("[data-day-dusk]"), msg = box.querySelector("[data-day-note]");
    const r = dayFrom(W.info.day, dEl.value, uEl.value);
    for (const [input, key] of [[dEl, "dawn"], [uEl, "dusk"]]) {
      input.classList.toggle("bad", Boolean(r[key]));
      if (r[key]) input.title = t(r[key]); else input.removeAttribute("title");
    }
    msg.textContent = r.ok ? "" : `${[...new Set([r.dawn, r.dusk].filter(Boolean).map((m) => t(m)))].join(" ")} ${t("Nothing is written until it is corrected.")}`;
    if (!r.ok || JSON.stringify(r.day) === JSON.stringify(W.info.day)) return;
    edit(() => setPath(W.info, "day", r.day), { panel: false });
  }
  /** the two fields of an encounter table's `travel`: written together (SPEC §10.8), or marked and not written */
  function editTravel(el) {
    const box = el.closest("[data-travel]"), o = formObj(el);
    if (!box || !o) return;
    const hEl = box.querySelector("[data-travel-hours]"), cEl = box.querySelector("[data-travel-chance]"), msg = box.querySelector("[data-travel-note]");
    const tpl = W.templateOf(o), r = travelFrom(o.travel ?? tpl?.travel, hEl.value, cEl.value);
    for (const [input, key] of [[hEl, "hours"], [cEl, "chance"]]) {
      input.classList.toggle("bad", Boolean(r[key]));
      if (r[key]) input.title = t(r[key]); else input.removeAttribute("title");
    }
    msg.textContent = r.lost ? t("A chance needs hours of travel: it is not written until you give them.") : r.ok ? "" : `${[r.hours, r.chance].filter(Boolean).map((m) => t(m)).join(" ")} ${t("Nothing is written until it is corrected.")}`;
    // a chance with no hours changes nothing: what was typed stays in the field, with its reason
    if (!r.ok) return;
    // no hours, and no travel of its own: nothing to remove, and with a template behind, its travel shows again
    if (r.travel === undefined && o.travel === undefined) { if (tpl?.travel) render({ panel: true }); return; }
    if (JSON.stringify(r.travel) === JSON.stringify(o.travel)) return;
    // the panel is not drawn again: what was typed stays, with the note
    edit(() => setPath(o, box.dataset.path, r.travel), { panel: false });
  }
  const formObj = (el) => { const id = el.closest("[data-obj]")?.dataset.obj; return id === "world" ? W.info : W.get(id); };
  function grow(ta) { ta.style.height = "auto"; ta.style.height = `${Math.min(400, ta.scrollHeight + 2)}px`; }

  // ---------- the plan: pointer ----------

  /** the cell under the pointer, in the level's frame, and where in it */
  function hit(ev) {
    const r = svg.getBoundingClientRect();
    const ux = (ev.clientX - r.left) / U + VIEW.minX;
    const uy = (ev.clientY - r.top) / U + VIEW.minY * (GEO.hex ? ROW_H : 1);
    const [x, y] = GRID.cellAt(ux, uy);
    const [cx, cy] = centre(x, y);
    // the nearest side, unless the pointer is near the middle
    let side = null, bd = Infinity;
    for (const d of DIRS()) {
      const [a, b] = edgePts(x, y, d);
      const dd = ((a[0] + b[0]) / 2 - ux) ** 2 + ((a[1] + b[1]) / 2 - uy) ** 2;
      if (dd < bd) { bd = dd; side = d; }
    }
    const middle = Math.hypot(cx - ux, cy - uy) < (GEO.hex ? 0.22 : 0.25);
    return { x, y, side, middle, ux, uy };
  }
  /** what is at a cell of the level: the room (placed rooms before the owner), and what the cell holds */
  function at(x, y) {
    const items = levelItems().reverse();
    for (const it of items) {
      const c = World.at(it.g, x - it.ox, y - it.oy);
      if (c === " ") continue;
      return { loc: it.loc, lx: x - it.ox, ly: y - it.oy, c, info: W.cellInfo(it.loc, c) };
    }
    return null;
  }
  /** the thing a click on a cell selects: the next one of the cell after the one selected, so each is reached in turn */
  function pickIn(info) {
    const ids = info.ids || [];
    return ids[(ids.indexOf(SEL) + 1) % ids.length];
  }
  /** a level cell in the frame of the location painted */
  function local(A, x, y) {
    if (A.id === LEVEL) return { x, y };
    if (A.origin) return { x: x - A.origin.x, y: y - A.origin.y };
    return null;
  }

  /** paints cells of the level (its coordinates) into the location being drawn */
  function paintCells(list) {
    const A = W.get(ACTIVE);
    if (!A || !list.length) return false;
    const erase = BRUSH === "erase";
    // only the cells a cylinder or a sphere has
    if (!erase) list = list.filter(([x, y]) => W.onMap(LEVEL, x, y));
    if (!list.length) return false;
    // never over another room of this level
    if (A.id !== LEVEL) {
      const occ = W.occupancy(LEVEL, curLevel());
      list = list.filter(([x, y]) => { const o = occ.get(`${x},${y}`); return !o || o === A.id; });
      if (!list.length) return false;
    }
    let shift = [0, 0], placed = false;
    if (!local(A, ...list[0])) {
      // a room not drawn yet: its first cell places it
      if (erase || A.parent !== LEVEL) return false;
      if (curLevel() !== undefined) A.level = curLevel();
      W.placeAt(A.id, list[0][0], list[0][1], ".");
      placed = true;
      if (W.lastShift) shift = [W.lastShift.dx, W.lastShift.dy];
    }
    const g = W.grid(A);
    const c = erase ? " " : BRUSH_CHAR[BRUSH] ?? W.terrainGlyph(A, BRUSH);
    const cells = [];
    for (const [x0, y0] of list) {
      const l = local(A, x0 + shift[0], y0 + shift[1]);
      const cur = World.at(g, l.x, l.y);
      const kind = W.cellInfo(A, cur).kind;
      if (!erase && (kind === "thing" || kind === "passage")) continue;
      if (cur === c || (erase && cur === " ")) continue;
      cells.push({ x: l.x, y: l.y, c });
    }
    if (cells.length) W.paint(A.id, cells);
    else if (A.shape) W.writeGrid(A, W.grid(A)); // a terrain character given but not drawn goes away
    return cells.length > 0 || placed;
  }
  // the cells between two corners, by rows and columns
  function rectCells(a, b) {
    const out = [];
    for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) out.push([x, y]);
    return out;
  }

  on(svg, "pointerdown", (ev) => {
    if (ev.button !== 0 || !W || SPACE) return;
    const h = hit(ev);
    const here = at(h.x, h.y);
    if (TOOL === "select") {
      if (!here) return;
      if (here.info.id) return select(pickIn(here.info));
      return select(here.loc.id);
    }
    if (TOOL === "paint" && !paintsOwn(W.get(ACTIVE))) {
      // in the world itself: a rectangle that becomes a new room
      if (BRUSH === "erase" || BRUSH === "solid") return;
      ev.preventDefault();
      svg.setPointerCapture(ev.pointerId);
      STROKE = { newRoom: true, rect: true, done: new Set(), start: [h.x, h.y], changed: false };
      return;
    }
    if (TOOL === "paint") {
      ev.preventDefault();
      if (W.isGame) return note(t("This is a game’s copy: a game is changed in the viewer, not here. To work on the world, make a world as prepared from it."));
      svg.setPointerCapture(ev.pointerId);
      begin();
      STROKE = { done: new Set([`${h.x},${h.y}`]), changed: false, start: [h.x, h.y], rect: SHAPE === "rect" || ev.shiftKey };
      if (!STROKE.rect) { STROKE.changed = paintCells([[h.x, h.y]]); renderLevel(); }
      return;
    }
    if (TOOL === "passage") {
      if (!here || here.c === "#") return;
      // an existing passage or thing: selected, not drawn over, unless the pointer is on a wall of its cell
      // that none of its passages is on: a second door in a corner is added to the cell (§8.2)
      if (here.info.id && !freeWall(here, h)) return select(pickIn(here.info));
      const kind = h.middle ? "inside" : edgeKind(here.loc, here.lx, here.ly, h.side);
      if (kind === "solid") return;
      ev.preventDefault();
      svg.setPointerCapture(ev.pointerId);
      PSTROKE = { loc: here.loc, side: kind === "wall" ? h.side : null, start: [here.lx, here.ly], cells: [[here.lx, here.ly]], at: [h.ux, h.uy], level: [h.x, h.y] };
      return hover(h, ev);
    }
    const A = W.get(ACTIVE);
    const mine = here && here.loc.id === ACTIVE && here.c !== "#";
    if (!mine) {
      if (here && here.loc.id !== ACTIVE && here.loc.id !== LEVEL) { ACTIVE = here.loc.id; SEL = here.loc.id; render(); }
      return;
    }
    if (TOOL === "thing") {
      if (PENDING) {
        const id = PENDING;
        PENDING = null;
        edit(() => W.place(A.id, id, here.lx, here.ly));
        return select(id);
      }
      return newThing(A, here.lx, here.ly);
    }
  });

  /** what is across side `d` of a room's cell: "wall" (another space: a room, outside), "inside" (the same room), "solid" */
  function edgeKind(R, lx, ly, d) {
    const g = W.grid(R), ox = R.id === LEVEL ? 0 : R.origin.x, oy = R.id === LEVEL ? 0 : R.origin.y;
    if (SURF) {
      const inside = sidesOf(g, ox, oy)(ox + lx, oy + ly, d);
      return inside === null ? "solid" : inside ? "inside" : "wall"; // a pentagon has no sixth side
    }
    const c2 = World.at(g, ...World.step(g.hex, World.shifted(g, ly), lx, ly, d));
    return c2 === "#" ? "solid" : c2 === " " ? "wall" : "inside";
  }
  /** whether the pointer is on a wall of a cell holding things, on a side none of its passages is on */
  function freeWall(here, h) {
    if (h.middle || !h.side || here.loc.id !== ACTIVE || edgeKind(here.loc, here.lx, here.ly, h.side) !== "wall") return false;
    return !here.info.ids.some((i) => W.get(i)?.type === "passage" && !FLOOR_NATURES.has(W.get(i).nature) && doorSide(here.loc, i, h.side));
  }
  /** the cells a passage being drawn takes, from its first cell to (x, y) of the level */
  function passageCells(x, y) {
    const { loc: R, side, start } = PSTROKE;
    const end = R.id === LEVEL ? [x, y] : [x - R.origin.x, y - R.origin.y];
    // a door runs along its wall: one row, or one column
    if (side && !GEO.hex) { if (side === "up" || side === "down") end[1] = start[1]; else end[0] = start[0]; }
    const g = W.grid(R);
    const ok = ([cx, cy]) => {
      const k = W.cellInfo(R, World.at(g, cx, cy)).kind;
      if (!["floor", "road", "terrain"].includes(k) && !(side && ["thing", "passage"].includes(k))) return false;
      return side ? edgeKind(R, cx, cy, side) === "wall" : true;
    };
    const list = rectCells(start, end).filter(ok);
    return list.length ? list : [start];
  }
  function endPassage() {
    const { loc: A, side, cells } = PSTROKE;
    PSTROKE = null;
    if (!side) return newPassage(A, cells, null);
    // across the wall: the room (or the plan of the place) on the other side
    const g = W.grid(A);
    const owners = new Set(cells.map(([cx, cy]) => {
      const ox = A.id === LEVEL ? 0 : A.origin.x, oy = A.id === LEVEL ? 0 : A.origin.y;
      const [nx, ny] = World.step(g.hex, World.shifted(g, cy), cx, cy, side);
      const to = SURF ? SURF.step(ox + cx, oy + cy, side) : [nx + ox, ny + oy];
      const o = to && (at(...to) || (SURF && at(to[0] + SURF.width, to[1])));
      return o && o.c !== "#" ? o.loc.id : "";
    }));
    const [other] = owners;
    // two spaces that exist: the passage is made at once, as the last one was
    if (owners.size === 1 && other && other !== A.id) {
      let p;
      edit(() => { p = W.addPassage({ fromId: A.id, cells, side, nature: LAST_NATURE, target: { existing: other } }); });
      if (p) select(p.id);
      return;
    }
    newPassage(A, cells, side);
  }
  on(svg, "pointermove", (ev) => {
    if (!W) return;
    const h = hit(ev);
    if (STROKE && TOOL === "paint" && ev.buttons & 1 && !STROKE.rect && !STROKE.done.has(`${h.x},${h.y}`)) {
      STROKE.done.add(`${h.x},${h.y}`);
      if (paintCells([[h.x, h.y]])) { STROKE.changed = true; renderLevel(); }
    }
    if (PSTROKE && ev.buttons & 1) {
      // a drag along a wall says which wall: across the drag, on the side nearer where it started
      if (!GEO.hex && (h.x !== PSTROKE.level[0] || h.y !== PSTROKE.level[1])) {
        const along = Math.abs(h.ux - PSTROKE.at[0]) > Math.abs(h.uy - PSTROKE.at[1]) ? "x" : "y";
        const [sx, sy] = PSTROKE.level;
        const pick = along === "y" ? (PSTROKE.at[0] - sx < 0.5 ? ["left", "right"] : ["right", "left"]) : (PSTROKE.at[1] - sy < 0.5 ? ["up", "down"] : ["down", "up"]);
        const R = PSTROKE.loc;
        const walls = pick.filter((d) => edgeKind(R, PSTROKE.start[0], PSTROKE.start[1], d) === "wall");
        if (walls.length) PSTROKE.side = walls[0];
        else if (PSTROKE.side && (along === "y") === (PSTROKE.side === "up" || PSTROKE.side === "down")) PSTROKE.side = null;
      }
      PSTROKE.cells = passageCells(h.x, h.y);
    }
    STROKE_END = [h.x, h.y];
    hover(h, ev);
  });
  let STROKE_END = null;
  const endStroke = () => {
    if (PSTROKE) return endPassage();
    if (STROKE?.newRoom) {
      const occ = W.occupancy(LEVEL);
      const list = rectCells(STROKE.start, STROKE_END || STROKE.start).filter(([x, y]) => !occ.get(`${x},${y}`) && W.onMap(LEVEL, x, y));
      STROKE = null;
      renderLevel();
      if (list.length) newRoomFrom(list);
      return;
    }
    if (!STROKE) return;
    if (STROKE.rect && STROKE_END) STROKE.changed = paintCells(rectCells(STROKE.start, STROKE_END));
    const changed = STROKE.changed;
    STROKE = null;
    if (changed) done(); else UNDO.pop();
  };
  on(svg, "pointerup", endStroke);
  on(svg, "pointercancel", endStroke);
  on(svg, "pointerleave", () => { tip.hidden = true; const hv = svg.querySelector(".hover"); if (hv) hv.setAttribute("d", ""); });

  function hover(h, ev) {
    const hv = svg.querySelector(".hover");
    const here = at(h.x, h.y);
    let d = "";
    let edge = false;
    if (PSTROKE) {
      const { loc: R, side, cells } = PSTROKE;
      const ox = R.id === LEVEL ? 0 : R.origin.x, oy = R.id === LEVEL ? 0 : R.origin.y;
      edge = !!side;
      d = cells.map(([cx, cy]) => {
        if (!side) return poly(corners(cx + ox, cy + oy));
        const [a, b] = edgePts(cx + ox, cy + oy, side);
        return `M${px(a).join(" ")}L${px(b).join(" ")}`;
      }).join("");
    } else if (TOOL === "passage" && here && here.c !== "#" && (!here.info.id || freeWall(here, h))) {
      const kind = h.middle ? "inside" : edgeKind(here.loc, here.lx, here.ly, h.side);
      if (kind === "wall") { const [a, b] = edgePts(h.x, h.y, h.side); d = `M${px(a).join(" ")}L${px(b).join(" ")}`; edge = true; }
      else if (kind === "inside") d = poly(corners(h.x, h.y));
    } else if (STROKE?.rect) d = rectCells(STROKE.start, [h.x, h.y]).map(([x, y]) => poly(corners(x, y))).join("");
    else if (TOOL !== "select") d = poly(corners(h.x, h.y));
    hv.setAttribute("d", d);
    hv.classList.toggle("edge", edge);
    if (!here) { tip.hidden = true; return; }
    const o = here.info.id ? W.get(here.info.id) : null, more = (here.info.ids || []).slice(1).map((i) => W.nameOf(W.get(i)));
    tip.textContent = o ? `${[W.nameOf(o), ...more].join(" + ")} · ${W.nameOf(here.loc)}` : W.nameOf(here.loc);
    const r = canvas.getBoundingClientRect();
    tip.style.left = `${ev.clientX - r.left + canvas.scrollLeft + 14}px`;
    tip.style.top = `${ev.clientY - r.top + canvas.scrollTop + 14}px`;
    tip.hidden = false;
  }

  // a room's name on the plan; long names are shortened (pointing at the room shows the whole name)
  function roomLabel(name, x, y, n, state) {
    const [X, Y] = px([x, y]);
    const short = name.length > 28 ? `${name.slice(0, 27)}…` : name;
    return `<text class="room-name${state}" x="${X}" y="${Y}" dy=".35em" data-n="${n}">${esc(short)}</text>`;
  }
  // names that would overlap are hidden: the room being drawn or selected first, then the biggest
  function declutter() {
    const first = (el) => (/\b(active|sel)\b/.test(el.getAttribute("class")) ? 1 : 0);
    const els = [...svg.querySelectorAll(".room-name")].sort((a, b) => first(b) - first(a) || b.dataset.n - a.dataset.n);
    const kept = [];
    for (const el of els) {
      let r;
      try { r = el.getBBox(); } catch { return; } // not displayed
      const hit = kept.some((k) => r.x < k.x + k.width + 4 && r.x + r.width + 4 > k.x && r.y < k.y + k.height && r.y + r.height > k.y);
      if (hit) el.setAttribute("visibility", "hidden"); else kept.push(r);
    }
  }

  // ---------- dialogs ----------

  function ask(title, html, onOk, okLabel = t("Create")) {
    dlg.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>${html}<menu><button value="ok" class="btn primary">${esc(okLabel)}</button><button value="cancel" class="btn" formnovalidate>${esc(t("Cancel"))}</button></menu></form>`;
    dlg.returnValue = "";
    dlg.onclose = () => { if (dlg.returnValue === "ok") onOk(new FormData(dlg.querySelector("form"))); };
    dlg.showModal();
    dlg.querySelector("input:not([type=radio]), select")?.focus();
  }
  function message(title, lines, extra = "") {
    dlg.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><menu>${extra}<button value="ok" class="btn primary">OK</button></menu></form>`;
    dlg.onclose = null;
    dlg.showModal();
  }

  // the browser's alert() and confirm() are not used: they stop the page, and some browsers and
  // tools answer them by themselves
  function closeDlg() { if (dlg.open) { dlg.onclose = null; dlg.close(); } }
  /** a question: onOk runs only if the user says yes */
  function confirmIn(title, paras, onOk, okLabel, danger = false) {
    closeDlg();
    dlg.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>${[].concat(paras).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("")}<menu><button value="ok" class="btn ${danger ? "danger-btn" : "primary"}">${esc(okLabel)}</button><button value="cancel" class="btn" formnovalidate>${esc(t("Cancel"))}</button></menu></form>`;
    dlg.returnValue = "";
    dlg.onclose = () => { if (dlg.returnValue === "ok") onOk(); };
    dlg.showModal();
    dlg.querySelector("button[value=cancel]").focus();
  }
  /** a message, with OK */
  function note(text) {
    closeDlg();
    dlg.innerHTML = `<form method="dialog"><p>${esc(text)}</p><menu><button value="ok" class="btn primary">OK</button></menu></form>`;
    dlg.onclose = null;
    dlg.showModal();
  }

  function newThing(A, x, y) {
    ask(t("New: {0}", t(TYPE_LABEL[THING])), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off"></label>`, (fd) => {
      let id;
      edit(() => {
        const o = W.addThing(THING, A.id, String(fd.get("name")).trim());
        W.place(A.id, o.id, x, y);
        id = o.id;
      });
      select(id);
    });
  }

  function newPassage(A, cells, side) {
    const P = W.get(A.parent);
    const placeParent = P ? W.get(P.parent) || P : A;
    const roomParent = P || A;
    const locs = W.doc.objects.filter((o) => o.type === "location" && !o.template && o.id !== A.id);
    const natures = side ? NATURES.filter((n) => !FLOOR_NATURES.has(n)) : [...FLOOR_NATURES];
    const html = `
      <label class="f">${esc(t("What it is"))}<select name="nature">${natures.map((n) => `<option value="${n}">${esc(t(n))}</option>`).join("")}</select></label>
      ${side ? "" : `<label class="f">${esc(t("It goes"))}<select name="vertical"><option value="down">${esc(t("down"))}</option><option value="up">${esc(t("up"))}</option></select></label>`}
      <fieldset class="f"><legend>${esc(t("It leads to"))}</legend>
        <label class="radio"><input type="radio" name="to" value="sibling" checked> ${esc(t("a new room in {0}", W.nameOf(roomParent)))}</label>
        <input name="sibling" placeholder="${esc(t("Name of the room"))}" autocomplete="off">
        <label class="radio"><input type="radio" name="to" value="place"> ${esc(t("a new place in {0}, with its first room", W.nameOf(placeParent)))}</label>
        <span class="pair"><input name="place" placeholder="${esc(t("Name of the place (a building, a floor…)"))}" autocomplete="off"><input name="room" placeholder="${esc(t("Name of its first room"))}" autocomplete="off"></span>
        <select name="kind"><option value="${W.kindOf(A)}">${esc(t(W.kindOf(A) === "hex" ? "hexes" : "squares"))}</option><option value="${W.kindOf(A) === "hex" ? "square" : "hex"}">${esc(t(W.kindOf(A) === "hex" ? "squares" : "hexes"))}</option></select>
        <label class="radio"><input type="radio" name="to" value="existing"> ${esc(t("a place that exists"))}</label>
        <select name="existing">${locs.map((l) => `<option value="${esc(l.id)}">${esc(W.ancestors(l.id).map((a) => W.nameOf(a)).join(" › "))}</option>`).join("")}</select>
      </fieldset>
      <label class="f">${esc(t("Name of the passage (optional)"))}<input name="name" autocomplete="off"></label>`;
    ask(side ? t("New passage in the wall") : t("New passage in the floor or ceiling"), html, (fd) => {
      const to = fd.get("to");
      const target = to === "existing" ? { existing: fd.get("existing") }
        : to === "place" ? { place: String(fd.get("place")).trim() || t("New place"), room: String(fd.get("room")).trim() || t("Entrance"), kind: fd.get("kind") }
        : { sibling: String(fd.get("sibling")).trim() || t("New room") };
      const names = target.sibling !== undefined ? [target.sibling] : target.place !== undefined ? [target.place, target.room] : [];
      namesOk(names, () => {
        let p;
        edit(() => { p = W.addPassage({ fromId: A.id, cells, side, vertical: fd.get("vertical"), nature: fd.get("nature"), name: String(fd.get("name") || "").trim(), target }); });
        if (p) { SEL = p.id; render(); }
      });
    });
    // typing a name picks its choice
    dlg.querySelectorAll("input[name=sibling], input[name=place], input[name=room], select[name=kind], select[name=existing]").forEach((i) => i.addEventListener("focus", () => {
      const v = i.name === "existing" ? "existing" : i.name === "sibling" ? "sibling" : "place";
      dlg.querySelector(`input[type=radio][value=${v}]`).checked = true;
    }));
  }

  /** a room drawn in the world itself: named, then made of those cells */
  function newRoomFrom(list) {
    const P = W.get(LEVEL);
    ask(t("New room in {0}", W.nameOf(P)), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off"></label>`, (fd) => {
      const name = String(fd.get("name")).trim();
      namesOk([name], () => {
        let r;
        edit(() => {
          r = W.addLocation({ name, parent: P.id, kind: W.levelKind(P.id) });
          ACTIVE = r.id;
          paintCells(list);
        });
        ACTIVE = r.id;
        select(r.id);
      });
    });
  }

  /** places named like others: the user is warned about each, and may keep the names; then go() */
  function namesOk(names, go) {
    const [name, ...rest] = names;
    if (name === undefined) return go();
    const same = W.sameName(name);
    if (!same.length) return namesOk(rest, go);
    const where = same.map((o) => W.ancestors(o.id).map((a) => W.nameOf(a)).join(" › ")).join("; ");
    confirmIn(t("Another place has this name"), t("There is already a place named “{0}”: {1}. Keep this name anyway?", name, where), () => namesOk(rest, go), t("Keep the name"));
  }

  /** a key made for a passage: loot in a room the user picks, linked as what opens it */
  function newKey(p) {
    const locs = W.doc.objects.filter((l) => l.type === "location" && !l.template);
    const path = (l) => W.ancestors(l.id).map((a) => W.nameOf(a)).join(" › ");
    ask(t("New key"), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off" value="${esc(t("Key: {0}", W.nameOf(p)))}"></label>
      <label class="f">${esc(t("Where it is found"))}<select name="room">${locs.map((l) => `<option value="${esc(l.id)}"${l.id === p.a ? " selected" : ""}>${esc(path(l))}</option>`).join("")}</select></label>`, (fd) => {
      const name = String(fd.get("name")).trim();
      edit(() => {
        const k = W.addThing("loot", fd.get("room"), name);
        k.items = [{ name }];
        p.key = [...(p.key || []), k.id];
      });
    });
  }

  function moveTo(id) {
    const o = W.get(id);
    const list = W.parentsFor(id);
    const path = (l) => W.ancestors(l.id).map((a) => W.nameOf(a)).join(" › ");
    ask(t("Move {0}", W.nameOf(o)), `<label class="f">${esc(t("Into"))}<select name="parent">${list.map((l) => `<option value="${esc(l.id)}">${esc(path(l))}</option>`).join("")}</select></label>
      <p class="quiet small">${esc(t("What is inside it moves with it. Its passages stay."))}</p>`, (fd) => reparent(id, fd.get("parent")), t("Move"));
  }
  function reparent(id, parentId) {
    let ok = false;
    edit(() => { ok = W.reparent(id, parentId); });
    if (!ok) { UNDO.pop(); return; }
    LEVEL = null;
    select(id);
  }

  function addRoom(parentId) {
    const P = W.get(parentId);
    ask(t("New room in {0}", W.nameOf(P)), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off"></label>
      ${!P.shape && !W.rooms(P.id).some((r) => r.shape) ? `<label class="f">${esc(t("Grid"))}<select name="kind"><option value="${W.levelKind(P.id)}">${esc(t(W.levelKind(P.id) === "hex" ? "hexes" : "squares"))}</option><option value="${W.levelKind(P.id) === "hex" ? "square" : "hex"}">${esc(t(W.levelKind(P.id) === "hex" ? "squares" : "hexes"))}</option></select></label>` : ""}`, (fd) => {
      namesOk([String(fd.get("name")).trim()], () => {
        let r;
        edit(() => {
          const kind = fd.get("kind") || W.levelKind(P.id);
          if (fd.get("kind")) W.kinds.set(`level:${P.id}`, kind);
          r = W.addLocation({ name: String(fd.get("name")).trim(), parent: P.id, kind });
        });
        LEVEL = P.id;
        ACTIVE = r.id;
        SEL = r.id;
        TOOL = "paint";
        render();
      });
    });
  }

  function newWorld() {
    if (DIRTY) return confirmIn(t("New world"), t("Start a new world? “{0}” will be closed: download it first to keep your changes.", W.info.title || ""), askNewWorld, t("Continue"));
    askNewWorld();
  }
  function askNewWorld() {
    ask(t("New world"), `<label class="f">${esc(t("Title"))}<input name="title" required autocomplete="off"></label>
      <label class="f">${esc(t("Grid"))}<select name="kind"><option value="square">${esc(t("squares"))}</option><option value="hex">${esc(t("hexes"))}</option></select></label>
      <label class="f">${esc(t("Cell size"))}<span class="pair"><input name="size" type="number" min="0" step="any" value="5"><input name="unit" value="ft" list="owe-units"></span></label>`, (fd) => {
      const doc = blankWorld({ title: String(fd.get("title")).trim(), size: Number(fd.get("size")) || 5, unit: String(fd.get("unit")).trim() || "ft" });
      const kind = fd.get("kind");
      load(doc, null, [[doc.objects[0].id, kind], [`level:${doc.objects[0].id}`, kind]]);
      save();
    });
    const kindSel = dlg.querySelector("select[name=kind]");
    kindSel.addEventListener("change", () => {
      dlg.querySelector("input[name=size]").value = kindSel.value === "hex" ? 1 : 5;
      dlg.querySelector("input[name=unit]").value = kindSel.value === "hex" ? "mi" : "ft";
    });
  }

  function remove(id) {
    const o = W.get(id);
    if (o === W.root) return note(t("The world's first place cannot be deleted."));
    const { gone, refs } = W.removal(id);
    const others = gone.filter((g) => g.id !== id);
    confirmIn(t("Delete “{0}”?", W.nameOf(o)), [
      others.length && t("This also deletes: {0}.", others.map((g) => W.nameOf(g)).join(", ")),
      refs.length && t("These point at it and will no longer: {0}.", refs.map((r) => W.nameOf(r)).join(", ")),
    ], () => {
      const back = o.type === "location" ? o.parent : o.type === "passage" ? ACTIVE : o.parent;
      edit(() => W.remove(id));
      select(W.get(back) ? back : W.root.id);
    }, t("Delete"), true);
  }

  // ---------- preview ----------

  function preview() {
    const V = OPT.preview;
    if (!V?.mount) return;
    const box = $(".preview");
    box.hidden = false;
    const start = W.get(ACTIVE)?.type === "location" ? ACTIVE : W.root.id;
    history.replaceState(history.state, "", `${location.pathname}${location.search}#${encodeURIComponent(start)}`);
    PV = V.mount(box.querySelector(".preview-body"), { world: structuredClone(W.doc), start, storageKey: false, setTitle: false, locale: OPT.locale });
  }
  function closePreview() {
    if (PV) { PV.destroy(); PV = null; }
    $(".preview").hidden = true;
    history.replaceState(history.state, "", `${location.pathname}${location.search}`);
    render();
  }

  // ---------- events ----------

  // Enter in a field keeps the page: only the dialogs' forms are sent, and those close by themselves
  on(ROOT, "submit", (ev) => { if (ev.target.method !== "dialog") ev.preventDefault(); });
  on(ROOT, "click", (ev) => {
    const T = (s) => ev.target.closest(s);
    let b;
    if (T("[data-new]")) return newWorld();
    if (T("[data-download]")) return download();
    if (T("[data-story]")) return downloadStory();
    if (T("[data-undo]")) return undo();
    if (T("[data-redo]")) return redo();
    if (T("[data-preview]")) return preview();
    if (T("[data-preview-close]")) return closePreview();
    if ((b = T("[data-action]"))) return OPT.actions?.[Number(b.dataset.action)]?.onSelect?.();
    if ((b = T("[data-tool]"))) return setTool(b.dataset.tool);
    if ((b = T("[data-shape]"))) { SHAPE = b.dataset.shape; return renderToolOpts(); }
    if ((b = T("[data-brush]"))) { BRUSH = b.dataset.brush; return renderToolOpts(); }
    if ((b = T("[data-give-place]"))) {
      const to = $("[data-give-place-in]")?.value, id = b.dataset.givePlace;
      let ok = false;
      edit(() => { ok = W.givePlace(id, to); }, { panel: true });
      if (!ok) UNDO.pop();
      return;
    }
    if (T("[data-make-prepared]")) {
      return confirmIn(t("Make a world as prepared"), [
        t("The game is taken off this copy; the copy itself is not changed in your files. Save the result as a new file."),
        t("How things stand now stays as it is: what is defeated, taken, open or lit. Nothing puts them back as they were prepared: that needs the original file."),
        t("A creature or NPC of unknown whereabouts has no place: give each one before you use the world."),
      ], () => {
        FILE = null;
        edit(() => { W.asPrepared(); }, { unlock: true });
      }, t("Make a world as prepared"));
    }
    if (T("[data-kind-add]")) {
      let key = "new-kind";
      for (let i = 2; Object.hasOwn(W.ownKinds, key) || Object.hasOwn(BUILTIN_KINDS, key); i++) key = `new-kind-${i}`;
      return edit(() => { (W.info.kinds ||= {})[key] = { name: t("New kind"), moves: "difficult", color: "#9aa7b0" }; });
    }
    if ((b = T("[data-kind-del]"))) {
      const key = b.dataset.kindDel, uses = W.usesOfKind(key);
      if (uses.length && !Object.hasOwn(BUILTIN_KINDS, key)) return note(t("{0} places use “{1}”: change their ground or terrain first.", uses.length, W.ownKinds[key]?.name || key));
      return edit(() => { delete W.info.kinds[key]; if (!Object.keys(W.info.kinds).length) delete W.info.kinds; if (BRUSH === key) BRUSH = "floor"; });
    }
    if (T("[data-cancel-pending]")) { PENDING = null; return render({ panel: false }); }
    if ((b = T("[data-zoom]"))) { const r = canvas.getBoundingClientRect(); return zoomAt(b.dataset.zoom > 0 ? 1.25 : 0.8, { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }
    if ((b = T("[data-inside]"))) return openInside(b.dataset.inside);
    if ((b = T("[data-add-room]"))) return addRoom(b.dataset.addRoom);
    if ((b = T("[data-lv]"))) { LVKEY.set(LEVEL, b.dataset.lv); if (W.get(ACTIVE)?.origin) ACTIVE = LEVEL; return render(); }
    if ((b = T("[data-lv-add]"))) return addLevel(b.dataset.lvAdd);
    if ((b = T("[data-lv-move]"))) return edit(() => W.moveLevel(b.dataset.place, b.dataset.key, Number(b.dataset.lvMove)));
    if ((b = T("[data-lv-del]"))) return edit(() => W.removeLevel(b.dataset.place, b.dataset.lvDel));
    if ((b = T("[data-sel]"))) return select(b.dataset.sel);
    if ((b = T("[data-move]"))) {
      const [dx, dy] = b.dataset.move.split(",").map(Number);
      let ok = true;
      edit(() => { ok = W.move(SEL, dx, dy); });
      if (!ok) { UNDO.pop(); note(t("Another room is in the way.")); }
      return;
    }
    if ((b = T("[data-reparent]"))) return moveTo(b.dataset.reparent);
    if ((b = T("[data-wrap]"))) {
      const id = b.dataset.wrap;
      ask(t("A new place around {0}", W.nameOf(W.get(id))), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off" placeholder="${esc(t("a building, a floor, a district…"))}"></label>`, (fd) => {
        const name = String(fd.get("name")).trim();
        namesOk([name], () => {
          edit(() => W.wrap(id, name));
          select(id);
        });
      });
      return;
    }
    if ((b = T("[data-add-thing]"))) {
      const type = b.parentElement.querySelector("[data-add-type]").value;
      const parent = b.dataset.addThing;
      ask(t("New: {0}", t(TYPE_LABEL[type])), `<label class="f">${esc(t("Name"))}<input name="name" required autocomplete="off"></label>`, (fd) => {
        let id;
        edit(() => { id = W.addThing(type, parent, String(fd.get("name")).trim()).id; });
        select(id);
      });
      return;
    }
    if ((b = T("[data-place]"))) {
      PENDING = b.dataset.place;
      const place = W.placeOf(PENDING);
      if (place) { if (!drawnHere(place)) LEVEL = levelOf(place); ACTIVE = place.id; }
      TOOL = "thing";
      return render({ panel: false });
    }
    if ((b = T("[data-unplace]"))) { const id = b.dataset.unplace; return edit(() => W.placements(id).forEach((p) => W.unplace(p.loc.id, id))); }
    if ((b = T("[data-place-at]"))) {
      PENDING = SEL;
      const L = W.get(b.dataset.placeAt);
      if (!drawnHere(L)) LEVEL = levelOf(L);
      ACTIVE = L.id;
      TOOL = "thing";
      return render({ panel: false });
    }
    if ((b = T("[data-unplace-at]"))) { const L = b.dataset.unplaceAt; return edit(() => W.unplace(L, SEL)); }
    if ((b = T("[data-delete]"))) return remove(b.dataset.delete);
    if ((b = T("[data-row-add]"))) {
      const o = formObj(b);
      const path = b.dataset.rowAdd;
      return edit(() => {
        const list = getPath(o, path) || structuredClone(W.templateOf(o) ? getPath(W.templateOf(o), path) || [] : []);
        list.push(path.endsWith("entries") ? { text: "" } : { name: "" });
        setPath(o, path, list);
      });
    }
    if ((b = T("[data-row-del]"))) {
      const o = formObj(b);
      const path = b.dataset.rowDel;
      return edit(() => { const list = getPath(o, path); list.splice(Number(b.dataset.i), 1); setPath(o, path, list); });
    }
    if ((b = T("[data-id-del]"))) {
      const o = formObj(b);
      const path = b.dataset.idDel;
      return edit(() => setPath(o, path, (getPath(o, path) || []).filter((x) => x !== b.dataset.val)));
    }
  });
  on(ROOT, "change", (ev) => {
    const el = ev.target;
    if (el.matches("[data-open]")) {
      const f = el.files[0];
      el.value = "";
      if (!f) return;
      const read = () => f.text().then((txt) => { try { load(txt, f.name); save(); } catch (err) { note(err instanceof SyntaxError ? t("This file is not valid JSON.") : err.message); } });
      if (DIRTY) return confirmIn(t("Open"), t("Open “{0}”? “{1}” will be closed: download it first to keep your changes.", f.name, W.info.title || ""), read, t("Continue"));
      read();
      return;
    }
    if (el.matches("[data-thing]")) { THING = el.value; return; }
    if (el.matches("[data-lv-only]")) { LV_ONLY = el.checked; return renderLevel(); }
    if (el.matches("[data-lv-name]")) return edit(() => W.renameLevel(el.dataset.place, el.dataset.lvName, el.value));
    if (el.matches("[data-active]")) {
      ACTIVE = el.value;
      SEL = el.value;
      return render();
    }
    if (el.matches("[data-id-add]")) {
      const o = formObj(el);
      const path = el.dataset.idAdd;
      if (el.value === "__new") { el.value = ""; return newKey(o); }
      if (el.value) edit(() => setPath(o, path, [...(getPath(o, path) || []), el.value]));
      return;
    }
    if (el.closest("[data-kind]") && el.matches("[data-kind-key], [data-kind-prop]")) return editKind(el);
    if (el.matches("[data-surface], [data-surface-size]")) {
      const loc = formObj(el), size = el.matches("[data-surface-size]");
      if (size && !el.checkValidity()) { el.classList.add("bad"); return; }
      return edit(() => W.setSurface(loc.id, size ? loc.surface.form : el.value, size ? Number(el.value) : undefined), { panel: true });
    }
    if (el.matches("[data-travel-hours], [data-travel-chance]")) return editTravel(el);
    if (el.matches("[data-day-dawn], [data-day-dusk]")) return editDay(el);
    if (el.matches("[data-used]")) {
      const o = formObj(el);
      if (o) edit(() => setPath(o, "used", usedWith(o.used, Number(el.dataset.used), el.checked)), { panel: false });
      return;
    }
    if (el.matches("[data-light-source], [data-light-bright], [data-light-dim], [data-light-unit], [data-light-lit], [data-light-fixed]")) return editLight(el);
    if (el.matches("[data-light-half]")) {
      const o = formObj(el);
      if (!o || !isHalves(o.light)) return;
      // the keys of the object the editor does not know stay; a half left empty goes, and the object with it when nothing is left
      const next = lightHalfWith(o.light, el.dataset.lightHalf, el.value);
      return edit(() => setPath(o, "light", next), { panel: true });
    }
    if (el.matches("[data-type=light]") && el.value === SPLIT) {
      const o = formObj(el);
      if (!o) return;
      const one = lightSplit(getPath(o, "light"));
      return edit(() => setPath(o, "light", one), { panel: true });
    }
    if (el.matches("[data-type=light]")) {
      const o = formObj(el);
      if (!o) return;
      return edit(() => setPath(o, "light", el.value || undefined), { panel: true });
    }
    if (!el.matches("[data-path]")) return;
    const o = formObj(el);
    if (!o) return;
    let v;
    try { v = coerce(el); el.classList.remove("bad"); } catch (err) { el.classList.add("bad"); el.title = err.message; return; }
    const path = el.dataset.path;
    // the panel is drawn again only when what it shows around the fields depends on it
    const structural = /(^|\.)direction$|^nature$|^flow$/.test(path) || (path === "name" && o.type === "location");
    if (path === "nature" && o.type === "passage" && v && !FLOOR_NATURES.has(v)) LAST_NATURE = v;
    edit(() => {
      setPath(o, path, v);
      // a grid is a whole: size and unit together, or neither
      const whole = el.dataset.whole;
      if (whole) { const g = getPath(o, whole); if (g && (g.size === undefined || !g.unit)) { if (g.size === undefined && !g.unit) setPath(o, whole, undefined); } }
    }, { panel: structural });
    if (el.dataset.type === "check") el.value = checkText(v);
  });
  // the tree: a place dropped on another goes inside it
  let DRAGGED = null;
  const dropOn = (ev) => {
    const n = ev.target.closest?.(".tree .node[data-sel]");
    return n && DRAGGED && W.parentsFor(DRAGGED).some((l) => l.id === n.dataset.sel) ? n : null;
  };
  on(ROOT, "dragstart", (ev) => {
    const n = ev.target.closest?.("[data-drag]");
    if (!n) return;
    DRAGGED = n.dataset.drag;
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", W.nameOf(W.get(DRAGGED)));
  });
  on(ROOT, "dragover", (ev) => {
    const n = dropOn(ev);
    ROOT.querySelectorAll(".tree .drop").forEach((e) => e !== n && e.classList.remove("drop"));
    if (!n) return;
    ev.preventDefault();
    n.classList.add("drop");
  });
  on(ROOT, "drop", (ev) => {
    const n = dropOn(ev);
    ROOT.querySelectorAll(".tree .drop").forEach((e) => e.classList.remove("drop"));
    if (!n) return;
    ev.preventDefault();
    const id = DRAGGED;
    DRAGGED = null;
    reparent(id, n.dataset.sel);
  });
  on(ROOT, "dragend", () => { DRAGGED = null; ROOT.querySelectorAll(".tree .drop").forEach((e) => e.classList.remove("drop")); });
  on(ROOT, "input", (ev) => { if (ev.target.matches("textarea")) grow(ev.target); });
  // moving the plan by hand (openworld-map): the wheel and two fingers zoom about the pointer;
  // dragging pans with the Select tool, or with any tool while the space bar is held
  let SPACE = false;
  /** zoom by f, keeping the point of the plan under the client point at where it is */
  function zoomAt(f, at) {
    const u = Math.max(10, Math.min(80, U * f));
    if (Math.abs(u - U) < 1e-6) return;
    const rh = GEO.hex ? ROW_H : 1;
    const r0 = svg.getBoundingClientRect();
    const ux = (at.x - r0.left) / U + VIEW.minX, uy = (at.y - r0.top) / U + VIEW.minY * rh;
    U = u;
    renderLevel();
    const r1 = svg.getBoundingClientRect();
    canvas.scrollLeft += r1.left + (ux - VIEW.minX) * U - at.x;
    canvas.scrollTop += r1.top + (uy - VIEW.minY * rh) * U - at.y;
  }
  const HAND = gestures(canvas, {
    canStart: (ev) => !!W && (SPACE || TOOL === "select") && !!ev.target.closest(".plan"),
    pan: (dx, dy) => { canvas.scrollLeft -= dx; canvas.scrollTop -= dy; tip.hidden = true; },
    zoom: (f, at) => W && zoomAt(f, at),
    wheel: () => !!W && $(".preview").hidden,
  });
  CLEANUP.push(() => HAND.destroy());
  const spaceUp = () => { SPACE = false; ROOT.classList.remove("space"); };
  on(document, "keyup", (ev) => { if (ev.key === " " && SPACE) { ev.preventDefault(); spaceUp(); } });
  on(window, "blur", spaceUp);
  on(document, "keydown", (ev) => {
    if (ev.key === " " && !ev.repeat && W && $(".preview").hidden && !dlg.open && ROOT.contains(ev.target === document.body ? svg : ev.target)
      && !ev.target.closest("input, textarea, select, [contenteditable], .panel, dialog")) {
      ev.preventDefault(); SPACE = true; ROOT.classList.add("space"); return;
    }
    if (ev.key === " " && SPACE) { ev.preventDefault(); return; }
  });
  on(document, "keydown", (ev) => {
    if (!W || !$(".preview").hidden || dlg.open) return;
    if (ev.target !== document.body && !ROOT.contains(ev.target)) return;
    const typing = ev.target.closest("input, textarea, select, [contenteditable]");
    const mod_ = ev.metaKey || ev.ctrlKey;
    if (mod_ && !typing && (ev.key === "z" || ev.key === "Z")) { ev.preventDefault(); return ev.shiftKey ? redo() : undo(); }
    if (mod_ && !typing && ev.key === "y") { ev.preventDefault(); return redo(); }
    if (typing || mod_ || ev.altKey) return;
    const tool = ev.key === "Escape" ? "select" : { p: "paint", d: "passage", t: "thing" }[ev.key.toLowerCase()];
    if (tool) setTool(tool);
  });
  on(window, "beforeunload", (ev) => { if (DIRTY && !STORE && !OPT.onChange) { ev.preventDefault(); ev.returnValue = ""; } });

  // ---------- start ----------

  let kept = null;
  if (STORE) { try { kept = JSON.parse(localStorage.getItem(STORE) || "null"); } catch { /* nothing kept */ } }
  if (!kept?.text) kept = null;
  const given = OPT.world;
  const givenText = typeof given === "string" ? given : given ? JSON.stringify(given) : null;
  if (given && kept?.dirty && kept.text !== givenText) {
    // a world is given, but the one kept here has changes that were not downloaded: it stays
    // open until the user says to replace it
    load(kept.text, kept.name, kept.kinds);
    DIRTY = true;
    let title = "";
    try { title = (typeof given === "string" ? JSON.parse(given) : given).world?.title || ""; } catch { /* named below by its file */ }
    confirmIn(t("Open “{0}”?", title || OPT.fileName || t("Untitled world")),
      t("“{0}” has changes that were not downloaded. Opening another world replaces it: download it first to keep them.", W.info.title || t("Untitled world")),
      () => { try { load(given, OPT.fileName); save(); } catch (err) { note(err instanceof SyntaxError ? t("This file is not valid JSON.") : err.message); } },
      t("Open it"));
  } else if (given) {
    load(given, OPT.fileName);
    save();
  } else if (kept) {
    load(kept.text, OPT.fileName || kept.name, kept.kinds);
    DIRTY = !!kept.dirty; // still not downloaded, since it was kept
  } else {
    load(blankWorld({ title: t("New world") }), OPT.fileName);
    save();
  }

  const api = {
    /** a copy of the world being edited */
    getWorld: () => structuredClone(W.doc),
    /** the world as the text of an .owf file */
    getText: text,
    /** opens another world */
    setWorld(world, fileName) { load(world, fileName); save(); },
    /** removes the editor and its listeners */
    destroy() {
      if (PV) { PV.destroy(); PV = null; }
      CLEANUP.splice(0).forEach((f) => f());
      ROOT.innerHTML = "";
      ROOT.classList.remove("owe", "owm");
      delete ROOT.dataset.current;
      if (CURRENT === api) CURRENT = null;
    },
  };
  CURRENT = api;
  return api;
}
