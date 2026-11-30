import fs from "node:fs";
import path from "node:path";

const ROOTS = ["packages", "data", "tools", "docs"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".css", ".html", ".md"]);
const IGNORE_DIRS = new Set(["node_modules", "dist", ".git", "saves"]);

// Matches Unicode pictographic emoji, dingbats, emoticons, and variation selector-16.
const EMOJI_RE = /(\p{Extended_Pictographic}|\uFE0F)/u;

const violations = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      const text = fs.readFileSync(full, "utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const match = EMOJI_RE.exec(line);
        if (match) {
          violations.push(`${full}:${idx + 1} contains disallowed emoji character`);
        }
      });
    }
  }
}

for (const root of ROOTS) {
  walk(root);
}

if (violations.length > 0) {
  console.error("No-emoji check failed:");
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log("No-emoji check passed.");
