// The attributes the editor shows for each type of object (SPEC.md §6.2, §7, §9, §10).
// Field types: text, md (Markdown), enum, bool, int, check, list (strings), entries (a table),
// coins, ids, grid, orientation, side, json, nature, travel (hours and chance of an encounter table),
// light (how lit a place is), lightsource (a fixture or loot that gives light).
import { NATURES } from "./model.js";

const DIRS = ["", "n", "ne", "e", "se", "s", "sw", "w", "nw", "up", "down", "in", "out"];
export const TYPE_LABEL = {
  location: "Place", passage: "Passage", mob: "Creatures", loot: "Loot", trap: "Trap", npc: "NPC",
  fixture: "Feature", document: "Document", event: "Event", "encounter-table": "Encounter table",
  service: "Service", clue: "Clue",
};

// how a creature stands toward the players (SPEC §10.1, §10.4, from 0.17)
export const ATTITUDES = ["", "hostile", "wary", "neutral", "friendly", "allied"];
// what a game's copy says of a group of creatures (SPEC §5.3): one condition for all of them
const CREATURE_STATE = [
  { key: "alive", label: "Alive", type: "bool", def: true, hint: "Untick for a dead group: it stays where it fell, what it carries reachable (SPEC §10.1)." },
  { key: "conscious", label: "Conscious", type: "bool", def: true, hint: "Untick for a group knocked out and left behind: neither dead nor captured; what it carries is reachable (SPEC §10.1, from 0.18)." },
  { key: "attitude", label: "Attitude", now: "Attitude now", type: "enum", options: ATTITUDES, hint: "One value for the whole group; to part ways, split it into two." },
  { key: "captured", label: "Held prisoner", type: "bool", def: false, hint: "Apart from its attitude: a captured goblin may still be hostile (SPEC §10.1)." },
];

// shown on every object, after its own attributes; the rarer ones under "More"
const SHARED = [
  { key: "description", label: "Description", type: "md", hint: "What the players perceive. A quote starting with [!read] is read aloud." },
  { key: "notes", label: "DM notes", type: "md" },
];
export const MORE = [
  { key: "visibility", label: "Visibility", type: "enum", options: ["", "visible", "hidden", "dm-only"], def: "visible" },
  { key: "discovery", label: "Found with", type: "check" },
  { key: "where", label: "Where in its place", type: "text", hint: "south alcove, near the square…" },
  { key: "presence", label: "When it is there", type: "text", hint: "only at night…" },
  { key: "tags", label: "Tags", type: "list" },
  { key: "ext", label: "Game-system data (JSON)", type: "json", hint: "e.g. { \"dnd5e\": { \"hp\": 27 } }" },
];
const NAME = { key: "name", label: "Name", type: "text" };

export const FIELDS = {
  location: [
    NAME,
    { key: "access", label: "Its rooms are reached", type: "enum", options: ["", "open", "passages"], def: "open", labels: { open: "freely (a region, a town)", passages: "only through passages (a building)" } },
    { key: "entry", label: "Arriving, the party is in", type: "entry", hint: "When the party goes to this place without a passage (SPEC §7.2)." },
    { key: "group", label: "A group: drawn through its parts", type: "bool", def: false, hint: "A named region made of parts placed on the map it belongs to; its parts need no name of their own (SPEC §7.7)." },
    { key: "site", label: "Shown on maps as", type: "enum", options: ["", "village", "town", "city", "castle", "tower", "temple", "ruin", "cave", "mine", "camp", "farm", "port"] },
    { key: "bounded", label: "Bounded: leaving it takes a passage", type: "bool", def: true, inherit: true, hint: "Untick for open ground (fields, a street, a yard): the party then walks into any open place beside it (SPEC §7.5). Its places inherit it." },
    { key: "ground", label: "Ground", type: "enum", options: "kinds", hint: "What its ground is: how maps colour it, and how the party moves there (SPEC §7.6). Add kinds of your own in the world's panel." },
    ...SHARED,
    { key: "light", label: "Light", type: "light" },
    { key: "conditions", label: "Conditions", type: "list", hint: "fog, silence… separated by commas" },
    { key: "grid", label: "Cell size", type: "grid" },
    { key: "orientation", label: "Top of the plan", type: "orientation" },
    { key: "surface", label: "Its map joins up as", type: "surface" },
  ],
  passage: [
    NAME,
    { key: "nature", label: "What it is", type: "nature", options: NATURES },
    { key: "closure", label: "At the start", now: "Now", type: "enum", options: ["", "open", "closed", "locked", "barred"] },
    { key: "lock", label: "Lock", type: "check" },
    { key: "key", label: "Opened by", type: "ids", of: ["loot", "document"] },
    { key: "length", label: "Length", type: "text", hint: "1½ miles, an hour bent double… Shown between its ends when they are apart on one plan (SPEC §8.9)." },
    { key: "flow", label: "Crossed", type: "enum", options: ["", "both", "a-to-b", "b-to-a"], def: "both", labels: { both: "both ways", "a-to-b": "only from {a}", "b-to-a": "only from {b}" } },
    ...SHARED,
    { key: "side_a", label: "From {a}", type: "side" },
    { key: "side_b", label: "From {b}", type: "side" },
  ],
  mob: [
    NAME,
    { key: "creatures", label: "Creatures", type: "entries", cols: [{ key: "name", label: "Name", required: true }, { key: "count", label: "Count", type: "int", width: 4 }, { key: "catalog", label: "Catalog", hint: "srd-5.1:goblin" }] },
    { key: "behavior", label: "Behaviour", type: "md" },
    ...CREATURE_STATE,
    ...SHARED,
  ],
  loot: [
    NAME,
    { key: "taken", label: "Taken by the players", type: "bool", def: false, hint: "It stays where it lay, so that a host can match it with its inventory (SPEC §10.2)." },
    { key: "items", label: "Items", type: "entries", cols: [{ key: "name", label: "Name", required: true }, { key: "quantity", label: "Qty", type: "int", width: 4 }, { key: "rarity", label: "Rarity", type: "enum", options: ["", "common", "uncommon", "rare", "very-rare", "legendary", "artifact"] }, { key: "value", label: "Value", width: 6 }, { key: "catalog", label: "Catalog" }, { key: "notes", label: "Notes" }] },
    { key: "coins", label: "Coins", type: "coins" },
    { key: "container", label: "Container", type: "text", hint: "chest, corpse, under the floorboards" },
    { key: "light", label: "Gives light", type: "lightsource" },
    ...SHARED,
  ],
  trap: [
    NAME,
    { key: "trigger", label: "Trigger", type: "text" },
    { key: "detect", label: "Spotted with", type: "check" },
    { key: "disarm", label: "Disarmed with", type: "check" },
    { key: "save", label: "Resisted with", type: "check" },
    { key: "effect", label: "Effect", type: "md" },
    { key: "armed", label: "Armed at the start", now: "Armed now", type: "bool", def: true },
    { key: "resets", label: "Re-arms after triggering", type: "bool", def: false },
    ...SHARED,
  ],
  npc: [
    NAME,
    { key: "role", label: "Role", type: "text", hint: "innkeeper, spy…" },
    { key: "attitude", label: "Attitude", now: "Attitude now", type: "enum", options: ATTITUDES, def: "neutral" },
    { key: "alive", label: "Alive", type: "bool", def: true },
    { key: "conscious", label: "Conscious", type: "bool", def: true, hint: "Untick for one knocked out and left behind: neither dead nor captured (SPEC §10.4, from 0.18)." },
    { key: "captured", label: "Held prisoner", type: "bool", def: false, hint: "Apart from its attitude: a captured goblin may still be hostile (SPEC §10.4)." },
    { key: "catalog", label: "Stat block", type: "text", hint: "srd-5.1:veteran" },
    { key: "goals", label: "Goals", type: "md" },
    { key: "personality", label: "Personality", type: "md" },
    ...SHARED,
  ],
  fixture: [NAME, { key: "interactions", label: "When used", type: "md" }, { key: "light", label: "Gives light", type: "lightsource" }, ...SHARED],
  document: [
    NAME,
    { key: "form", label: "Form", type: "text", hint: "letter, map, journal…" },
    { key: "text", label: "Text, as the players read it", type: "md" },
    ...SHARED,
  ],
  event: [
    NAME,
    { key: "trigger", label: "When", type: "text", required: (v) => !v("when") && !v("from") },
    { key: "effect", label: "What happens", type: "md" },
    { key: "repeat", label: "Happens", type: "enum", options: ["", "once", "each"], def: "once", labels: { once: "once", each: "each time" } },
    { key: "happened", label: "Has happened", type: "bool", def: false, when: (v) => v("repeat") !== "each", hint: "Only an event that happens once says it (SPEC §10.7)." },
    ...SHARED,
  ],
  "encounter-table": [
    NAME,
    { key: "mode", label: "Mode", type: "enum", options: ["", "roll", "sequence"], def: "roll", labels: { roll: "roll a die", sequence: "in order" } },
    { key: "die", label: "Die", type: "text", hint: "d12" },
    { key: "when", label: "When", type: "text", hint: "when the party camps" },
    { key: "travel", label: "Travel", type: "travel" },
    { key: "used", label: "Entries that have happened", type: "used", when: (v) => v("mode") === "sequence" },
    { key: "entries", label: "Entries", type: "entries", cols: [{ key: "range", label: "Roll", width: 5 }, { key: "text", label: "What happens" }, { key: "mob", label: "Creatures", type: "id", of: ["mob"] }] },
    ...SHARED,
  ],
  service: [
    NAME,
    { key: "offers", label: "Offers", type: "entries", cols: [{ key: "name", label: "Name", required: true }, { key: "price", label: "Price", width: 8 }, { key: "catalog", label: "Catalog" }] },
    { key: "hours", label: "Hours", type: "text" },
    ...SHARED,
  ],
  clue: [NAME, { key: "content", label: "What is learned", type: "md" }, ...SHARED],
};

export const SIDE = [
  { key: "direction", label: "Direction", type: "enum", options: DIRS },
  { key: "label", label: "Label", type: "text", hint: "north wall, behind the tapestry" },
  { key: "description", label: "Description", type: "md" },
  { key: "visibility", label: "Hidden from this side", type: "enum", options: ["", "visible", "hidden"], def: "visible" },
  { key: "discovery", label: "Found with", type: "check" },
  { key: "revealed_by", label: "Revealed by", type: "text", hint: "other-side, or the id of an event" },
];

export const WORLD_FIELDS = [
  { key: "title", label: "Title", type: "text", required: true },
  { key: "system", label: "Game system", type: "text", hint: "dnd5e, dnd5e-2024…", list: ["dnd5e", "dnd5e-2024"] },
  { key: "description", label: "Description", type: "md" },
  { key: "grid", label: "Cell size", type: "grid" },
  { key: "orientation", label: "Top of the plans", type: "orientation" },
  { key: "day", label: "The day", type: "day" },
];

export const DAWN = "06:00", DUSK = "18:00";
const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const minutes = (s) => { const m = TIME.exec(s); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
/** what the two fields of the world's `day` make of its own `day` (`old`, kept for the keys this editor does not know;
 *  SPEC §5.2): times "HH:MM" on 24 hours, a `dawn` before the `dusk`, the defaults for what is left empty. `ok`: whether
 *  it can be written; `day`: the new value, undefined for none; `dawn`, `dusk`: what is wrong with each. Unlike a
 *  default, a time typed that equals it is written as typed. */
export function dayFrom(old, dawnText, duskText) {
  const dawn = String(dawnText ?? "").trim(), dusk = String(duskText ?? "").trim();
  const out = { ok: true, day: undefined };
  const bad = "A time of day is written “06:30”: hours and minutes on 24 hours.";
  if (dawn && minutes(dawn) === null) { out.ok = false; out.dawn = bad; }
  if (dusk && minutes(dusk) === null) { out.ok = false; out.dusk = bad; }
  if (!out.ok) return out;
  if (minutes(dawn || DAWN) >= minutes(dusk || DUSK)) {
    out.ok = false;
    out.dawn = out.dusk = "The dawn comes before the dusk.";
    return out;
  }
  const day = old && typeof old === "object" && !Array.isArray(old) ? { ...old } : {};
  if (dawn) day.dawn = dawn; else delete day.dawn;
  if (dusk) day.dusk = dusk; else delete day.dusk;
  if (Object.keys(day).length) out.day = day;
  return out;
}

/** the entries of a `sequence` table that have happened (SPEC §10.8), `index` switched on or off: sorted, without repeats;
 *  undefined when none is left */
export function usedWith(used, index, on) {
  const set = new Set(Array.isArray(used) ? used : []);
  if (on) set.add(index); else set.delete(index);
  return set.size ? [...set].sort((a, b) => a - b) : undefined;
}

/** a check as one line: "Perception 15", "Perception 15 — with a light", or free text */
export function checkText(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  return `${v.skill ?? ""} ${v.dc ?? ""}`.trim() + (v.note ? ` — ${v.note}` : "");
}
export function parseCheck(s) {
  s = String(s).trim();
  if (!s) return undefined;
  // "skill DC" or "skill DC — note": the first number after a space that ends the text or comes
  // before a dash; looked for one number at a time, so a long text stays quick
  const num = /(?<!\s)\s+(\d+)/g; // only from the first space of a run: each run is read once
  for (let m = num.exec(s); m; m = num.exec(s)) {
    if (m.index === 0) continue;
    const rest = s.slice(num.lastIndex);
    const note = rest && /^\s+[—–-]\s+(\S.*)$/.exec(rest);
    if (rest && !note) continue;
    const c = { skill: s.slice(0, m.index), dc: Number(m[1]) };
    if (note) c.note = note[1];
    return c;
  }
  return s;
}

/** the hours of travel between two rolls (SPEC §10.8): a number above 0; "" when empty, null when it is not one */
export function parseTravelHours(s) {
  s = String(s ?? "").trim();
  if (!s) return "";
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** the chance of an encounter, "<n> in <m>" with 1 <= n <= m (SPEC §10.8, §15.2 rule 20): written
 *  the one way; "" when empty, null when it is not one */
export function parseTravelChance(s) {
  s = String(s ?? "").trim();
  if (!s) return "";
  const m = /^(\d+)\s+in\s+(\d+)$/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]), d = Number(m[2]);
  return Number.isSafeInteger(n) && Number.isSafeInteger(d) && n >= 1 && n <= d ? `${n} in ${d}` : null;
}
/** what the two fields of `travel` make of an encounter table's own `travel` (`old`, kept for the keys
 *  this editor does not know). `ok`: whether it can be written; `travel`: the new value, undefined for
 *  none; `hours` and `chance`: what is wrong with each, if anything; `lost`: a chance left with no
 *  hours, which is not written. Hours emptied: `travel` goes whole. */
export function travelFrom(old, hoursText, chanceText) {
  const h = parseTravelHours(hoursText), c = parseTravelChance(chanceText);
  const out = { ok: true, travel: undefined };
  if (h === null) { out.ok = false; out.hours = "Hours of travel are a number above 0: 4, 0.5…"; }
  if (c === null) { out.ok = false; out.chance = "A chance is written “1 in 6”: two whole numbers, the first at least 1 and at most the second."; }
  if (!out.ok) return out;
  if (h === "") {
    out.lost = c !== "";
    return out;
  }
  const travel = old && typeof old === "object" && !Array.isArray(old) ? { ...old } : {};
  travel.hours = h;
  if (c) travel.chance = c; else delete travel.chance;
  out.travel = travel;
  return out;
}

/** how lit a place is (SPEC §7.8) */
export const LIGHTS = ["bright", "dim", "dark", "daylight"];
/** what a light source is, with its usual reaches in feet [bright, dim] (SPEC §10.11) */
export const LIGHT_SOURCES = { candle: [5, 10], torch: [20, 40], lamp: [15, 45], lantern: [30, 60], brazier: [20, 40], fireplace: [20, 40], campfire: [20, 40] };
/** whether a value from the world names a kind of source this editor knows (an own key: not "constructor") */
export const isSource = (s) => typeof s === "string" && Object.hasOwn(LIGHT_SOURCES, s);
const FT = 0.3048, EPS = 1e-9;
/** a reach: a number of 0 or more; "" when empty, null when it is not one */
export function parseReach(s) {
  s = String(s ?? "").trim();
  if (!s) return "";
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const toFt = (n, unit) => (unit === "m" ? n / FT : n);
const near = (a, b) => Math.abs(a - b) <= EPS;
/** the usual reaches of a source, in `unit`; undefined for none or "other" */
export function usualReaches(source, unit) {
  const r = isSource(source) ? LIGHT_SOURCES[source] : undefined;
  return r && r.map((n) => Math.round((unit === "m" ? n * FT : n) * 100) / 100);
}
/** what the fields of a light source (`f`: source "" for none, a kind, or "other"; bright and dim as typed;
 *  unit; lit and fixed as booleans) make of `old`, its own `light` or the template's, kept for the keys
 *  this editor does not know. Only what differs from the defaults is written. Result: `ok` (can be
 *  written), `light` (undefined: none), `errors` ({ bright, dim, source }: [text, ...values] each),
 *  `pending`: "other" with no reach yet, which is not written. Reaches are compared in feet. */
export function lightFrom(old, f) {
  const out = { ok: true, light: undefined, errors: {} };
  if (!f.source) return out;
  const unit = f.unit === "m" ? "m" : "ft";
  const b = parseReach(f.bright), d = parseReach(f.dim);
  if (b === null) out.errors.bright = ["Reaches are numbers of 0 or more: 20, 7.5…"];
  if (d === null) out.errors.dim = ["Reaches are numbers of 0 or more: 20, 7.5…"];
  if (b === null || d === null) return { ...out, ok: false };
  const usual = isSource(f.source) ? LIGHT_SOURCES[f.source] : undefined;
  // reaches in a unit this editor does not know cannot be compared with the usual ones: they are kept as they are
  const known = f.unit === "m" || f.unit === "ft" || !f.unit;
  const L = old && typeof old === "object" && !Array.isArray(old) ? { ...old } : {};
  // a kind this editor does not know is kept as it is, with its reaches
  if (f.source === "other") delete L.source; else L.source = f.source;
  const set = (key, v, def) => { if (v === "" || (known && def !== undefined && near(toFt(v, unit), def))) delete L[key]; else L[key] = v; };
  set("bright", b, usual?.[0]);
  // without a source, a dim that is the bright one is not written
  set("dim", d, usual ? usual[1] : b === "" ? undefined : toFt(b, unit));
  if (unit === "m" || (f.unit && f.unit !== "ft")) L.unit = f.unit; else delete L.unit;
  if (f.lit === false) L.lit = false; else delete L.lit;
  if (f.fixed === true) L.fixed = true; else delete L.fixed;
  if (f.source === "other" && L.bright === undefined && L.dim === undefined) return { ...out, ok: false, pending: true };
  // dim reaches at least as far as bright, once the usual reaches apply (SPEC §15.2, rule 21)
  const eb = b === "" ? (usual ? usual[0] : 0) : toFt(b, unit);
  const ed = d === "" ? (usual ? usual[1] : eb) : toFt(d, unit);
  if (known && ed < eb - EPS) {
    const conv = (ft) => Math.round((unit === "m" ? ft * FT : ft) * 100) / 100;
    const e = ["Dim to {0} {2} is less than bright to {1} {2}.", conv(ed), conv(eb), unit];
    if (d !== "") out.errors.dim = e;
    if (b !== "" || d === "") out.errors.bright = e;
    return { ...out, ok: false };
  }
  out.light = L;
  return out;
}

/** a check that is a condition (`{ has }`, `{ can_see }`…, SPEC §10.12) rather than `{ skill, dc, note }`: not edited here */
export const isCondition = (v) => !!v && typeof v === "object" && !Array.isArray(v) && !("skill" in v) && !("dc" in v) && !("note" in v);
/** the structure of OWF 0.19 (SPEC §10.12 to §10.20) the editor does not edit yet, kept as it is */
export const RULE_KEYS = ["actions", "on", "knows", "may", "variants"];
/** on an event or a trap only (an encounter table's `when` is its own field) */
export const TRIGGER_KEYS = ["when", "if", "check", "then", "fail"];
/** the checks of a trap, a door or a hidden thing that may hold a condition instead */
export const CHECK_KEYS = ["discovery", "detect", "disarm", "save", "lock"];
/** which of those an object has, with how many entries (null for one that is not a list or a table of triggers) */
export function ruleNotes(o) {
  const out = [];
  const keys = [...RULE_KEYS, ...(o?.type === "event" || o?.type === "trap" ? TRIGGER_KEYS : []), ...CHECK_KEYS];
  for (const key of keys) {
    const v = o?.[key];
    if (v === undefined) continue;
    // a check of the fields is shown there unless it is a condition
    if ((key === "check" || CHECK_KEYS.includes(key)) && !isCondition(v)) continue;
    out.push({ key, n: Array.isArray(v) ? v.length : v && typeof v === "object" && key === "on" ? Object.keys(v).length : null });
  }
  return out;
}
/** whether a `light` is the object form of 0.19, `{ day?, night? }` (SPEC §7.8) */
export const isHalves = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** a plain `light` as the two halves it stands for: `daylight` is bright by day and dark by night, a level is both,
 *  and nothing (or a value this editor does not know) starts as bright by day, dark by night */
export function lightSplit(cur) {
  if (isHalves(cur)) return cur;
  if (cur === "bright" || cur === "dim" || cur === "dark") return { day: cur, night: cur };
  return { day: "bright", night: "dark" };
}
/** the object `light` once one half (`"day"` or `"night"`) is set, or emptied with ""; the keys it does not know stay; undefined when nothing is left */
export function lightHalfWith(cur, half, value) {
  const next = { ...(isHalves(cur) ? cur : {}) };
  if (value) next[half] = value; else delete next[half];
  // both halves emptied and nothing else left: no `light` at all, never `{}` (SPEC §7.8)
  return Object.keys(next).length ? next : undefined;
}
