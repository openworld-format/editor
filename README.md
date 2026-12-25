# OpenWorld Editor

Editor for [OpenWorld Format](https://openworld.observer) (`.owf`) tabletop RPG worlds: draw square or hex floor plans, place doors, creatures, loot and traps, and link rooms and places together. Embeddable in any page.

It writes worlds that the [OpenWorld Viewer](https://github.com/openworld-format/viewer) shows, and opens any `.owf` file to change it.

- **Plans**: paint the cells of a room (floor, road, difficult terrain, water, solid), by rectangle or cell by cell, on squares or hexes. Rooms sit on their parent's grid; the editor keeps their positions right as plans grow.
- **Passages**: click or drag along a wall between two spaces for a door, an opening…, or in a room for stairs or a trapdoor. Between two rooms that exist, the door is made at once; otherwise say where it leads: a new room, a new place (a building, a floor) with its first room, or a place that exists. Stairs to a floor that exists lead to its room at the same spot, drawn on both plans.
- **The hierarchy**: move a place into another (Move to…, or drag it in the tree), or put it inside a new place (the building around a flat).
- **Things**: creatures, loot, traps, NPCs, features, documents, events, encounter tables and services, with all their attributes.
- **The tree of places**: Barovia contains Vallaki, Vallaki contains the Blue Water Inn…
- **How things are now** (format 0.17): creatures and NPCs are alive or not, held prisoner or not, with an attitude; loot is taken; once-events have happened; sequence tables have used entries; the world has its dawn and dusk. In a game's copy of a world (made by a host that plays it) the editor says so, lists the creatures whose whereabouts are unknown and gives them a place again.
- **Nothing is lost**: what the editor does not show (clues, game-system data) is kept as it was, and a saved file differs from the one opened only where it was edited.

Clues are not edited here yet. The story (quests, scenes) is not part of a world since OWF 0.7: opening an older world offers to download it as a separate file.

## Include it

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openworld-editor@0.1/dist/openworld-editor.min.css">
<script src="https://cdn.jsdelivr.net/npm/openworld-editor@0.1/dist/openworld-editor.min.js"></script>
```

or `npm install openworld-editor`, then

```js
import { mount } from "openworld-editor";
import "openworld-editor/css";
```

## Use it

```html
<div id="editor" style="height: 100vh"></div>
<script>
  OpenWorldEditor.mount("#editor");
</script>
```

The editor fills the element it is mounted in, so give that element a height. Without a `world`, it reopens the one kept in this browser, or starts a new one.

### Options

| Option | |
|---|---|
| `world` | The world to edit: an `.owf` object, or its JSON text. |
| `fileName` | The name it is downloaded as (default: from its title). |
| `onChange(world)` | Called with a copy of the world after each change. When given, the page keeps the world and the editor stores nothing. |
| `storageKey` | Without `onChange`, the world is kept in `localStorage` under this key (default `openworld-editor:world`). `false` keeps nothing. |
| `preview` | The OpenWorld Viewer (`window.OpenWorldViewer`, or the module): adds a Preview button that shows the world in it. Include the viewer's script and stylesheet yourself. |
| `home` | `{ href, label, title }`: a link before the world's title, back to your site. |
| `actions` | `[{ label, onSelect }]`: more buttons in the top bar. |
| `locale` | `"en"` (default), `"fr"`, or an object `{ "English text": "translation" }`. |
| `setTitle` | `false` leaves `document.title` alone. |

`mount` returns `{ getWorld(), getText(), setWorld(world, fileName), destroy() }`. One editor per page.

### Keys

`Esc` select, `P` paint, `D` passage, `T` thing, `Ctrl`/`⌘`+`Z` undo, `Ctrl`/`⌘`+`Shift`+`Z` redo. Shift while painting draws a rectangle.

### The model alone

`import { World, readWorld } from "openworld-editor/model"` gives the editing operations without the interface (painting cells, adding passages and things, deleting, upgrading old versions), for scripts and other tools.

## Develop

```sh
npm install        # also builds dist/
npm test           # the model's tests
npm run demo       # builds, then serves the demo at http://localhost:8644/demo/
```

The demo keeps its world in the browser; `?example` opens Brackenford, the format's example world (CC BY 4.0, see `demo/README.md`), and `?fr` shows the editor in French.

To release a version: set it in `package.json`, add its section to `CHANGELOG.md`, commit, then push a tag `vX.Y.Z`. The [release workflow](.github/workflows/release.yml) builds the package, publishes it on npm (with provenance) and creates the GitHub release with the `dist/` files attached.

## Licence

[MIT](LICENSE)
