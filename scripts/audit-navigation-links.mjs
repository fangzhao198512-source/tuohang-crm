import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(path.join(root, "frontend", "index.html"), "utf8");

const viewIds = [];
for (const match of html.matchAll(/<(?:div|section)\b[^>]*>/giu)) {
  const tag = match[0];
  if (!/\bclass="[^"]*\bview\b[^"]*"/iu.test(tag)) continue;
  const id = tag.match(/\bid="([^"]+)"/iu)?.[1];
  if (id) viewIds.push(id);
}
const viewSet = new Set(viewIds);
const duplicateViews = [...new Set(viewIds.filter((id, index) => viewIds.indexOf(id) !== index))];

function buttonEntries(fragment) {
  return [...fragment.matchAll(/<button\b[^>]*\bdata-view="([^"]+)"[^>]*>([\s\S]*?)<\/button>/giu)].map((match) => ({
    target: match[1],
    label: match[0].match(/\btitle="([^"]+)"/iu)?.[1]
      || match[2].replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim()
      || match[1],
    exists: viewSet.has(match[1])
  }));
}

const nav = html.match(/<nav\b[^>]*class="nav"[^>]*>([\s\S]*?)<\/nav>/iu)?.[1] || "";
const firstSectionIndex = nav.indexOf("<details");
const primary = buttonEntries(firstSectionIndex >= 0 ? nav.slice(0, firstSectionIndex) : nav);
const sections = [...nav.matchAll(/<details\b[^>]*class="nav-section"[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/details>/giu)].map((match) => ({
  section: match[1],
  entries: buttonEntries(match[2])
}));

const toolEntries = [...html.matchAll(/<button\b[^>]*\bdata-tool-view="([^"]+)"[^>]*>([\s\S]*?)<\/button>/giu)].map((match) => ({
  target: match[1],
  label: match[2].replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim(),
  exists: viewSet.has(match[1])
}));

const localAnchors = [...html.matchAll(/<a\b[^>]*\bhref="#([^"]+)"[^>]*>/giu)].map((match) => ({
  target: match[1],
  exists: Boolean(html.match(new RegExp(`\\bid=["']${match[1]}["']`, "u")))
}));

const allEntries = [...primary, ...sections.flatMap((section) => section.entries), ...toolEntries];
const broken = allEntries.filter((entry) => !entry.exists);
const targetCounts = allEntries.reduce((map, entry) => map.set(entry.target, (map.get(entry.target) || 0) + 1), new Map());
const repeatedTargets = [...targetCounts.entries()].filter(([, count]) => count > 1).map(([target, count]) => ({ target, count }));

const result = {
  ok: broken.length === 0 && duplicateViews.length === 0 && localAnchors.every((anchor) => anchor.exists),
  totals: {
    primary: primary.length,
    sections: sections.length,
    submenuEntries: sections.reduce((sum, section) => sum + section.entries.length, 0),
    toolEntries: toolEntries.length,
    views: viewSet.size
  },
  primary,
  sections,
  toolEntries,
  broken,
  duplicateViews,
  brokenLocalAnchors: localAnchors.filter((anchor) => !anchor.exists),
  repeatedTargets
};

console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
