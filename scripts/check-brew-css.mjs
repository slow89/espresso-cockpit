import { readdirSync, readFileSync } from "node:fs";
import postcss from "postcss";

// The tablet runs Android WebView 91. Check the CSS delivered by Vite, including lazy chunks.
const assets = "dist/assets";
const problems = [];
let foundRows = false;

for (const file of readdirSync(assets).filter((name) => name.endsWith(".css"))) {
  const from = `${assets}/${file}`;
  const css = postcss.parse(readFileSync(from, "utf8"), { from });
  css.walkRules((rule) => {
    if (!/\.brew-|\[data-brew-mode/.test(rule.selector)) return;
    const location = `${file}:${rule.source.start.line}`;
    // A single invalid selector discards the whole comma-separated rule.
    if (/:has\(|:nth-(?:last-)?child\([^)]*\sof\s/i.test(rule.selector)) {
      problems.push(`${location} unsupported selector in ${rule.selector}`);
    }
    rule.walkDecls((decl) => {
      if (/\bsubgrid\b|\d(?:[dls]v[wh]|cq(?:w|h|i|b|min|max))\b/i.test(decl.value)) {
        problems.push(`${location} unsupported sizing in ${decl}`);
      }
    });

    // A feature query cannot prove a working fallback. Require a base row outside @supports.
    if (!rule.selectors.includes(".brew-row")) return;
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === "atrule" && parent.name.toLowerCase() === "supports") return;
    }
    foundRows = true;
  });
}

if (!foundRows) problems.push("Missing base .brew-row rule in the production CSS");
if (problems.length)
  throw new Error("Brew CSS requires newer than WebView 91\n" + problems.join("\n"));
console.log("Brew CSS passed the WebView 91 layout checks.");
