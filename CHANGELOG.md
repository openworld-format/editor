# Changelog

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
