# Changelog

## 0.19.0 — 2026-12-27

Needs openworld-core ^0.17.0.

- **Upgrading an older world is core's.** The editor no longer has its own migration: `World.upgrade()` calls `upgrade` of `openworld-core` and keeps its world and its story. Each note of core (by its `code`) has a sentence in the editor's languages, English and French; the editor keeps its own words for the story (where to download it) and for the levels (where to rename them). New notes: places that now need swimming, wading or cannot be crossed (the 0.11 note is split by kind), passages that a compass direction now puts on a side (0.12), what captured creatures carry (0.18) and places no passage reaches (0.8). The version note is shown whenever the world is older, even when nothing else changed; a current world still shows nothing. `takeStory` is no longer exported; `UPGRADE_SENTENCES` is.
- Test: a note of core is told in the editor's words and in French; every code has a sentence.

## 0.18.0 — 2026-12-27

Follows OpenWorld Format 0.19. Needs openworld-core ^0.16.0. Worlds are saved in version 0.19; older ones open as before. Nothing in 0.19 changes the meaning of an older world, so nothing is pinned or written when the version is raised.

- **Light by day and by night** (SPEC §7.8). A place's "Light" has a new choice, "day and night apart…", which shows two lists, by day and by night, each `bright`, `dim`, `dark` or "as above" (the half comes from the nearest place above that gives it). A plain value becomes both halves (`daylight` becomes bright by day and dark by night); choosing a plain value again replaces the halves. What a place or a template above says is shown in words in the empty choice ("by day bright, by night as above"). Plain values work as before. The plan does not draw light, so the preview is unchanged.
- **What the editor does not edit yet** (SPEC §10.12 to §10.20). A world with `actions`, `on` (reactions), `knows`, `may`, `variants` or the conditions of an event or a trap (`when`, `if`, `check` as a condition, `then`, `fail`; listed on events and traps only, an encounter table's `when` stays its own field) is read and written back exactly, whatever else is changed. The panel of an object that has some lists them, with how many entries each has, so that an author knows they are there; they are not edited in this release.
- A check that is a condition (`{ has }`, `{ can_see }`…: `discovery`, `detect`, `disarm`, `save`, `lock`) is shown read-only as "condition, not edited here", cannot be typed over, and is listed with the rest. Emptying both halves of a light takes `light` off, never writing `{}`. An event's "When" (`trigger`) is needed only when it has no `when` and no `from`.
- Test: the crypt of the spec is opened, changed and saved with every new field as it was.

## 0.17.0 — 2026-12-25

Follows OpenWorld Format 0.18. Needs openworld-core 0.14. Worlds are saved in version 0.18; older ones open as before. Nothing in 0.18 changes the meaning of an older world, so nothing is pinned or written when the version is raised (the pins for doors before 0.4 and `bounded` before 0.10 stay as they were).

- **Conscious** (SPEC §10.1, §10.4). A creature (mob) or an NPC has "Conscious", beside "Alive", "Held prisoner" and "Attitude": untick it for one knocked out and left behind. It is written only when it is `false`, and is read-only in a game's copy like the other state fields. On the plan, a group or NPC that is defeated (not alive, not conscious or held prisoner: core's `defeated`) is drawn dashed and faded, where only a dead one was. The hint of "Alive" now speaks of a dead group.

## 0.16.0 — 2026-12-25

Follows OpenWorld Format 0.17 (needs openworld-core ^0.13.0). Worlds are saved in version 0.17; older ones open as before. Raising the version keeps their meaning: a door of a world before 0.4 with no `closure` is written `open`, and a place with `bounded: false` in a world before 0.10 (which ignored it) is written `bounded: true`; the editor says how many it wrote.

- **How things are now** (SPEC §5.3, §10). A creature (mob) or an NPC has "Alive", "Held prisoner" and an "Attitude" (hostile, wary, neutral, friendly, allied; an NPC's list grows by two values); a loot has "Taken by the players"; an event that happens once has "Has happened"; an encounter table in "in order" mode has the entries that have happened, ticked one by one (`used`). Each is written only when it differs from its default. On the plan, a defeated group and a loot that is taken are drawn dashed and faded.
- **The day** (SPEC §5.2). The world's panel has the dawn and dusk (`day`), the defaults 06:00 and 18:00 shown as placeholders. A time that is not "HH:MM" on 24 hours, or a dawn that is not before the dusk (the defaults count for what is empty), is marked and not written; keys of `day` the editor does not know are kept.
- **A game's copy** (SPEC §4, §5.3: a world with `game`). It is written only by applying a game's log, so the editor shows it and does not change it: every field and button of its panels is off, and any other change (painting, adding, moving, deleting) is refused with a message that a game is changed in the viewer. The notice above the places says so; "At the start" reads "Now", "Armed now", "Lit now". Creatures and NPCs with no parent are listed under "Whereabouts unknown", to look at. "Whereabouts unknown" and "Give it a place" are gone for a copy; in a world as prepared a creature with no place can still be given one. "Make a world as prepared from this copy" takes `game` off and lets you edit as usual; the file is then to be saved as a new one. It does not put things back as they were prepared (what is defeated, taken, open or lit stays as the copy has it, and creatures of unknown whereabouts have no place until given one): that needs the original file.
- Newer-than-editor files are told as version 0.17; keys the editor does not know (`game`, new attributes of later versions) are kept as they were.

## 0.15.1 — 2026-12-25

- **Fix: choosing a room with something marked on its plan.** A room holding a creature, loot, trap, fixture or a stair or trapdoor in its floor threw `(X + dx).toFixed is not a function` and its plan was not drawn. The marks are placed again, a single one centred on its cell and several side by side.

## 0.15.0 — 2026-12-22

Follows OpenWorld Format 0.16 (needs openworld-core ^0.12.0). Worlds are saved in version 0.16; older ones open as before, with nothing changed in them but their version.

- **Several things in one cell** (SPEC §8.2, §8.7). A thing, a trap or a door put on a cell that already holds something is added to it: the plan's `legend` then names a list of ids for that character (`X: [door-north, trap]`) instead of replacing the first. A second door drawn on the wall of a corner cell is added to the corner, each door on its own side. The plan draws every thing of the cell side by side; clicking the cell selects its things in turn. Taking a thing off the plan, or deleting it, keeps the others of its cell (a list of one becomes a plain id). On a cell of a character that fills several cells, the cell gets a character of its own naming the list, and the other cells keep theirs (an id may be under several keys when one is a list). Taking the thing off the other id gives the cell back its own character. Two doors on the same side of a cell share that side, each on its own part of it. The other end of a passage is found under every character its id stands under. Worlds with no list are read and written as before.

## 0.14.0 — 2026-12-21

Follows OpenWorld Format 0.15. Worlds are saved in version 0.15; older ones open as before, with nothing changed in them but their version.

- **Encounters on a journey** (SPEC §10.8). An encounter table has "Hours of travel between rolls" and "Chance of an encounter" (`1 in 6`; empty: always), written as its `travel`. Emptying the hours removes `travel`; a chance without hours is not written, and the form says so. Hours that are not a number above 0, and a chance that is not "n in m" with 1 ≤ n ≤ m, are marked and not written. A template's `travel` shows through in a table made from it, as a whole; keys of `travel` the editor does not know are kept.
- **Light** (SPEC §7.8, §10.11). A place has "Light" (bright, dim, dark, daylight); when it says nothing, the form shows what it inherits and from which place, or that nothing above says. A feature or a loot has "Gives light": a kind (candle, torch, lamp, lantern, brazier, fireplace, campfire) or "other", then "Bright to", "Dim to", the unit, "Lit at the start" and "Cannot be lit or put out", shown only once it gives light. The kind's usual reaches show as placeholders and only what differs from them is written; "none" removes `light`. Reaches that are not numbers, a dim reach shorter than the bright one (compared in feet once the usual reaches apply) and "other" with no reach are marked and not written. A template's `light` shows as inherited; changing anything copies all of it, since an own `light` replaces it. Keys the editor does not know are kept. A source in a place with no light stated above it says that its light will not show. The Conditions hint no longer names darkness.

## 0.13.0 — 2026-12-20

Follows OpenWorld Format 0.14.

- **Maps that join up with themselves** (SPEC §8.10). In the panel of a place whose map is made of hexes, "Its map joins up as" makes it a cylinder or a sphere, of the size you choose. The map is drawn unfolded, with only the cells it has; walls, doors and their directions are right across the joins, and a pentagon has five sides.
- **Parts of groups count on their map.** A room could be painted or moved over a part of a group, and a door between parts of two groups was drawn on one of its two plans only.

## 0.12.1 — 2026-12-18

- **Security: a world could run code in the page.** An object's type was written into the drawing and the lists without being escaped, so a hostile file could carry a script. Everything from a world is now escaped, and a file whose origins are not whole numbers is refused. Update if your page opens files from other people.
- No inline event handlers, so the editor works on a page whose Content-Security-Policy allows only `script-src 'self'`.

## 0.12.0 — 2026-12-17

- **Questions and messages in the page.** Deleting, opening a file over unsaved work, starting a new world, giving a place a name another place has: all ask in the editor's own dialog, not the browser's. Errors show in the page.
- **Unsaved work is not lost to a link.** Opening the editor on a world (from the viewer's "Edit") while the world kept in this browser has changes that were not downloaded keeps those changes and asks first: download them, or open the other world.
- **Stairs down from a room on no level** (a cellar under a room) give the new room its own plan, with the passage on it, so both ends are drawn.
- A check typed into a field is shown back the way it is stored ("Perception DC 15").
- In the tree, "no plan" is only shown for places with neither a plan nor rooms placed on one.
- **Labels on the plan.** A group's unnamed parts get one italic label for the group instead of one per part. Names over 28 characters are shortened. Labels that would overlap are hidden, the current and selected room's first.

## 0.11.1 — 2026-12-16

- The ground drawing announced in 0.11.0, which that release missed: a file-sync conflict had split it off into a stray copy of `src/editor.js`, published by mistake. Use this version rather than 0.11.0.

## 0.11.0 — 2026-12-16

- The wheel zooms about the pointer, and so does pinching on a trackpad or with two fingers; the − and + buttons zoom about the middle.
- Dragging the plan pans it with the Select tool, and with any tool while the space bar is held. With the Paint tool, dragging still paints.
- The ground is drawn as the viewer draws it, from [openworld-map](https://github.com/openworld-format/map): a place's ground (forest, hills, a world's own kinds…) in its colour, water in blue, difficult ground hatched.
- The cells' geometry is openworld-core's `DMShape.grid`.

## 0.10.0 — 2026-12-16

For OWF 0.13. Worlds are saved in version 0.13; older ones open as before.

- A passage's **Length** ("1½ miles", "an hour bent double"), shown by viewers between its ends when they are apart on one plan.

## 0.9.0 — 2026-12-16

For OWF 0.12. Worlds are saved in version 0.12; older ones open as before. Needs openworld-core 0.6.

- **Groups.** A place can be marked as a group (SPEC §7.7). Its parts are drawn and painted on the map the group is on, and selecting the group or one of its parts opens that map. A part with no name goes by its group's name and its id.
- **Footprints.** A site covering several cells is drawn on all of them. The footprint is kept as written when the world is saved.

## 0.8.0 — 2026-12-16

For OWF 0.11. Worlds are saved in version 0.11; older ones open as before. When a world from before 0.11 is opened, the editor says how many places now count as difficult ground, because from 0.11 a place's ground also sets how the party moves there.

- **Kinds of ground** in the world's panel: add ground of your own (an ice shelf, a lava field) with a name, how it moves (open, difficult, wading, swimming, impassable), a colour and notes for the DM. Renaming one renames it everywhere it is used, and one in use cannot be removed.
- The world's kinds can be chosen as a place's **Ground**, and they are **brushes** on plans, drawn in their own colour.
- Needs openworld-core 0.5.

## 0.7.0 — 2026-12-15

For OWF 0.10. Worlds are saved in version 0.10; older ones open as before and need no change.

- **Bounded** on a place: untick it for open ground, such as fields, a street or a yard, which the party leaves into any open neighbour with no passage. Its places inherit it, and the box shows the inherited value until you change it.
- **Ground** on a place: grassland, forest, hills, marsh…, for its colour on maps.
- **Impassable** brush: cliffs, rock faces, thickets no one gets through.
- Needs openworld-core 0.4.

## 0.6.2 — 2026-12-15

- Reading a check stays quick also on a long run of spaces with no number after it; 0.6.1 still took seconds on one.

## 0.6.1 — 2026-12-15

- **Long texts stay quick.** Reading a check ("Perception 14 — only by day") and trimming plans and texts no longer slow down on long runs of spaces or numbers. They read as before.
- The demo server (`npm run demo`) serves nothing outside the package folder, not even a neighbouring folder with a similar name.
- Releases install a fixed version of npm and run no package's install scripts.
- Needs openworld-core 0.3.1.

## 0.6.0 — 2026-12-11

Writes OWF 0.9.

- New fields on places: "Arriving, the party is in" (`entry`) and "Shown on maps as" (`site`).
- A site on one cell of its parent's map is drawn there; selecting it opens its own map.
- Needs openworld-core 0.3.

## 0.5.0 — 2026-12-10

Writes [OpenWorld Format 0.8](https://openworld.observer/spec#86-the-parent-chain). Depends on openworld-core 0.2.

- **Stacked levels.** The bar above the plan lists the levels of the place drawn, from top to bottom. You paint on the one shown; the others are drawn faded behind it, or hidden with "Only this level". Rooms only get in each other's way on the same level.
- **+ Level** adds a floor on top. The first time, the rooms already drawn go on a level you name too. The place's panel renames levels, moves them up and down, and removes empty ones.
- Stairs up or down to a new room put it on the level above or below, at the same spot.
- **Older worlds**: rooms of one place joined by stairs are put on levels, from what the passages say (`inferLevels` in openworld-core). The levels are named "Level 1", "Level 2"… and the editor says so when it opens the world.

## 0.4.2 — 2026-12-09

- **The repository moved** to the [openworld-format](https://github.com/openworld-format) organisation on GitHub. The old address redirects. Nothing else changes.

## 0.4.1 — 2026-12-09

- **The floor plan geometry comes from [openworld-core](https://github.com/openworld-format/core)**, in place of `openworld-viewer/shape`. The editor no longer depends on the viewer. Nothing else changes.

## 0.4.0 — 2026-12-09

- **OpenWorld Format 0.7.** Worlds are written in version 0.7, which no longer holds the scenario. Opening an older world takes its quests, scenes, what sits in them and where its clues lead out of the world, and offers to download them as `<name>.scenario.json`.

## 0.3.0 — 2026-12-09

- **OpenWorld Format 0.6.** Worlds are written in version 0.6: stairs, ladders and trapdoors going up or down stay in the floor even against a wall. Opening an older world brings it to 0.6 and names the stairs that were in a wall and are now in the floor.

## 0.2.0 — 2026-12-08

- **Rooms, never the world.** Painting in the world itself draws a rectangle that becomes a new room, named next. A world that already has a plan of its own keeps it.
- **Passages by dragging.** Drag along a wall for a door, an opening or a gate as wide as you like; drag in a room for stairs over several cells. The direction of the drag says which wall.
- **Doors only between two spaces**: on a wall between two rooms, or a room and the outside. Inside a room, a click makes stairs, a ladder, a trapdoor…
- **A door between two rooms that exist is made at once**, of the kind of the last one (a door at first); change it in the panel.
- **The Passage tool starts from any room**: choosing it selects nothing.
- **A door in a corner** is drawn on the wall it was put on, not on both.
- **Stairs between floors.** Stairs to a floor that exists lead to its room at the same spot and are drawn on both plans. Stairs, ladders and trapdoors always say up or down, even against a wall.
- **The hierarchy**: Move to… puts a place in another, or drag it in the tree; Put inside a new place… makes the building around a flat. Ids do not change; a place placed on a plan keeps its spot when it is free.
- **Names**: making or renaming a place with the name of another warns you, and says where the other one is.
- **Keys**: “Opened by” says when there is nothing to choose yet, and “+ New key…” makes the key (loot, in the room you pick) and links it.
- **Keys of the keyboard**: Esc select, P paint, D passage, T thing.

## 0.1.0 — 2026-12-08

The first version.

- **Worlds**: start a new one (squares or hexes, cell size), open an `.owf` file, download it. The world is kept in the browser between visits, or by the host page (`onChange`). Undo and redo.
- **Opening a world keeps everything**: quests, scenes, clues, `ext` data and attributes of later versions stay as they were read, and so do key order and indentation, so a saved file differs only where it was edited. Worlds of older versions are brought to 0.5, and the editor says what it changed.
- **Places**: the tree of places, as the world nests them. Rooms inside a place, drawn on its grid; a place's own plan (a region, a building's outline).
- **Plans**: paint cells as floor, road, difficult terrain, shallow or deep water, or solid; by rectangle or cell by cell; erase. A plan grows in any direction: origins, the rooms inside and the parent's plan follow. Move a room on its parent's plan.
- **Passages**: click a wall for a door, gate, opening… or the middle of a cell for stairs, a ladder, a trapdoor. The passage leads to the room across the wall, a new room (placed against the door), a new place with its first room (stairs line up with the floor below), or any place that exists. Directions the plans cannot show are written for you, and kept right when plans change.
- **Things**: creatures, loot, traps, NPCs, features, documents, events, encounter tables and services, with all their attributes; put on the plan or not; things inside things (what a band carries, a key in a chest). Templates: what an instance leaves empty shows the template's value.
- **Deleting** takes children and passages along, and says what pointed at it.
- **Preview** in the OpenWorld Viewer, when the page provides it.
- English and French.
