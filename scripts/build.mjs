// Builds dist/ from src/:
//   openworld-editor.js / .min.js   a classic script: sets window.OpenWorldEditor (include it like jQuery)
//   openworld-editor.esm.js         an ES module, for bundlers and <script type="module">
//   openworld-editor.css / .min.css the styles, all scoped under .owe
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const banner = `/*! ${pkg.name} ${pkg.version} | MIT License | https://github.com/gavrilo-bozovic/openworld-editor */`;
const outdir = path.join(root, "dist");
fs.rmSync(outdir, { recursive: true, force: true });

// browsers from early 2023 on: CSS nesting is lowered, color-mix() and :has() are kept
const target = ["chrome111", "firefox113", "safari16.4"];
const common = {
  entryPoints: [path.join(root, "src/index.js")],
  bundle: true, target, banner: { js: banner }, logLevel: "warning",
  define: { __VERSION__: JSON.stringify(pkg.version) },
};
await Promise.all([
  esbuild.build({ ...common, format: "iife", globalName: "OpenWorldEditor", outfile: path.join(outdir, "openworld-editor.js") }),
  esbuild.build({ ...common, format: "iife", globalName: "OpenWorldEditor", minify: true, sourcemap: true, outfile: path.join(outdir, "openworld-editor.min.js") }),
  esbuild.build({ ...common, format: "esm", outfile: path.join(outdir, "openworld-editor.esm.js") }),
  esbuild.build({ entryPoints: [path.join(root, "src/editor.css")], bundle: true, target, banner: { css: banner }, logLevel: "warning", outfile: path.join(outdir, "openworld-editor.css") }),
  esbuild.build({ entryPoints: [path.join(root, "src/editor.css")], bundle: true, target, banner: { css: banner }, logLevel: "warning", minify: true, outfile: path.join(outdir, "openworld-editor.min.css") }),
]);
for (const f of fs.readdirSync(outdir)) console.log(`dist/${f}  ${(fs.statSync(path.join(outdir, f)).size / 1024).toFixed(1)} kB`);
