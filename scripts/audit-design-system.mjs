import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
const root = process.cwd(),
  errors = [];
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) =>
        entry.isDirectory()
          ? files(path.join(dir, entry.name))
          : path.join(dir, entry.name),
      ),
    )
  ).flat();
}
const sourceFiles = (await files(path.join(root, "src"))).filter((file) =>
  /\.(tsx?|css)$/.test(file),
);
let inlineCount = 0;
for (const file of sourceFiles) {
  const source = await readFile(file, "utf8");
  const relative = path.relative(root, file);
  if (/\.tsx?$/.test(file)) {
    for (const match of source.matchAll(/\bstyle\s*=/g)) {
      inlineCount++;
      errors.push(`${relative}: authored inline style`);
    }
    if (
      /from\s+['"]@radix-ui\//.test(source) &&
      !relative.startsWith("src/components/ui/")
    )
      errors.push(`${relative}: Radix primitive bypasses shared UI components`);
  }
  if (file.endsWith(".css") && !file.endsWith("tokens.css")) {
    if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(source))
      errors.push(`${relative}: color literal outside tokens`);
    const dimensions = [
      ...source.matchAll(/(?<![\w-])([0-9]+(?:\.[0-9]+)?)px\b/g),
    ].filter((match) => Number(match[1]) !== 0);
    if (dimensions.length)
      errors.push(`${relative}: nonzero pixel dimension outside tokens`);
  }
}
const manifest = JSON.parse(
  await readFile("public/icons/manifest.json", "utf8"),
);
if (manifest.some((icon) => icon.source !== "lucide-static"))
  errors.push("Icons are not exclusively Lucide SVG assets.");
const iconComponent = await readFile("src/components/ui/icon.tsx", "utf8");
if (!iconComponent.includes("assets/icons.svg"))
  errors.push("Active icon sprite is not the Lucide sprite.");
const styles = await readFile("src/styles.css", "utf8");
if (!styles.includes("assets/fonts/Geist-Variable.woff2"))
  errors.push("Geist Variable with its stylistic sets is not loaded.");
const tokens = await readFile("src/design-system/tokens.css", "utf8");
// Alternate a, l, I and round dots.
for (const feature of ["ss02", "ss03", "ss05", "ss08"])
  if (!tokens.includes(feature))
    errors.push(`Missing Geist alternate: ${feature}`);
const report = {
  checkedAt: new Date().toISOString(),
  sourceFiles: sourceFiles.length,
  authoredInlineStyles: inlineCount,
  icons: manifest.length,
  iconStyle: "Lucide, stroke from --icon-stroke",
  font: "Geist Variable, wght, ss02 ss03 ss05 ss08",
  errors,
  notes: [
    "Dynamic SVG fill in VisualMetadata represents extracted website colors, not interface theme colors.",
    "Radix may use runtime positioning styles internally; the application authors no inline style props.",
    "Zero lengths, percentages, grid fractions and SVG viewBox coordinates are structural values, not repeated visual tokens.",
  ],
};
await mkdir("qa/runtime", { recursive: true });
await writeFile(
  "qa/runtime/design-system-audit.json",
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
if (errors.length) process.exitCode = 1;
