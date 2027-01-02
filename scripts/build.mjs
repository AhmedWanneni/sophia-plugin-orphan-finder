import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const srcDir = path.join(rootDir, "src");
const outFile = path.join(rootDir, "main.js");

const files = fs
  .readdirSync(srcDir)
  .filter((name) => name.endsWith(".js"))
  .sort();

const entries = files.map((file) => {
  const code = fs.readFileSync(path.join(srcDir, file), "utf8");
  return `  ${JSON.stringify(file)}: function (module, exports, require) {\n${code}\n  }`;
});

const bundle = `/* Built from src/ via scripts/build.mjs — zero runtime dependencies. */
(function () {
  const __modules = {
${entries.join(",\n")}
  };
  const __cache = {};
  function __require(id) {
    const key = String(id).startsWith("./") ? String(id).slice(2) : String(id);
    const resolved = __modules[key]
      ? key
      : __modules[key + ".js"]
        ? key + ".js"
        : key;
    if (__cache[resolved]) return __cache[resolved].exports;
    const fn = __modules[resolved];
    if (!fn) throw new Error("Missing plugin module: " + id);
    const mod = { exports: {} };
    __cache[resolved] = mod;
    fn(mod, mod.exports, __require);
    return mod.exports;
  }
  module.exports = __require("index.js");
})();
`;

fs.writeFileSync(outFile, bundle, "utf8");
console.log(`Built main.js from ${files.length} module(s).`);
