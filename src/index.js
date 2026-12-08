// OpenWorld Editor: an editor for OpenWorld Format (.owf) worlds, embeddable in any page.
export { mount } from "./editor.js";
export { World, readWorld, blankWorld, slug, FORMAT_VERSION } from "./model.js";
export { LOCALES } from "./locales.js";
export const version = __VERSION__;
