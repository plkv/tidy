import { fontFamilies } from "./font-family-catalog.js";
const key = (value) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const families = new Map(fontFamilies.map((name) => [key(name), name]));
const aliases = new Map([
  ["suisseintl", "Suisse Intl"],
  ["intervariable", "Inter"],
  ["interui", "Inter"],
  ["sohne", "Söhne"],
  ["soehne", "Söhne"],
  ["sourcesans3", "Source Sans"],
  ["haasgrot", "Neue Haas Grotesk"],
  ["cofosans", "CoFo Sans"],
  ["cofoavito", "CoFo Avito"],
  ["suisseintlmono", "Suisse Intl Mono"],
]);
// Foundry prefixes written in capitals: ABC Diatype, GT America, PP Neue
// Montreal, TWK Lausanne, FK Grotesk, NB International, KMR Waldenburg, and
// abbreviations that are part of a name (DM Sans, IBM Plex).
const foundryPrefixes = new Set([
  "ABC",
  "GT",
  "PP",
  "TWK",
  "FK",
  "NB",
  "KMR",
  "STK",
  "DM",
  "IBM",
  "KH",
  "SN",
  "ITC",
  "LL",
  "TT",
  "BC",
  "AT",
  "MT",
  "URW",
  "CMU",
  "OCR",
  "YS",
  "DJR",
  "UI",
]);
// A family saved without its foundry prefix (Neue Montreal, Diatype) is the
// same family as the prefixed one the catalog knows (PP Neue Montreal).
const prefixed = new Map(
  fontFamilies
    .map((name) => [name, name.split(" ")])
    .filter(([, words]) => words.length > 1 && foundryPrefixes.has(words[0]))
    .map(([name, words]) => [key(words.slice(1).join(" ")), name]),
);
// Cuts of one family: optical sizes (Display, Text, Deck), packaging (Pro,
// Std, LT, Var) and numbered weights and sizes (Lausanne 450, DM Sans 9pt)
// fold into the family. Mono, widths and Serif stay apart: they are other
// designs. A few names keep the word because it tells two families apart.
const cut =
  /[\s_-]+(?:display|disp|text|txt|deck|headline|caption|micro|pro|std|lt|var|med|reg|edu|cyrillic|superfamily|leicht|buch|kr(?:ä|a)ftig|halbfett|dreiviertelfett|extrafett|fett|beta(?:[\s_-]*v?\d+)?(?:[\s_-][a-z])?|20\d\d|\d{2,3}|\d{1,2}\s?pt)$/i;
const wholeNames = new Set([
  "studiopro",
  "playfairdisplay",
  "crimsontext",
  "crimsonpro",
  "sourcecodepro",
]);
function family(name) {
  if (wholeNames.has(key(name))) return name;
  for (let next = name.replace(cut, "").trim(); next !== name; ) {
    if (!next || wholeNames.has(key(name))) break;
    name = next;
    next = name.replace(cut, "").trim();
  }
  return name;
}
// Operating system interface fonts and the browser's fallback face show up
// when a page asks for the system stack or its own font did not load. They say
// nothing about the site's type choice. Times New Roman, Arial and Helvetica
// stay: designers pick them on purpose.
const systemFonts = new Set([
  "sfns",
  "sfnsdisplay",
  "sfnstext",
  "sfpro",
  "sfprodisplay",
  "sfprotext",
  "sfprorounded",
  "sfmono",
  "sfcompact",
  "sanfrancisco",
  "systemui",
  "system",
  "applesystem",
  "blinkmacsystemfont",
  "segoeui",
  "segoeuiemoji",
  "segoeuisymbol",
  "segoeuivariable",
  "segoeserif",
  "segoeseriftext",
  "applecoloremoji",
  "notocoloremoji",
  "zapfdingbats",
  "lucidagrande",
  "times",
  "courier",
  "tahoma",
  "verdana",
  "ubuntu",
  "cantarell",
  "dejavusans",
  "dejavusanscondensed",
  "dejavuserif",
  "liberationsans",
  "liberationserif",
  "custom",
  "mycustomfont",
  "icons",
]);
const suffix =
  /(?:[\s_-]+|(?<=[a-z]))(?:extra[\s_-]?light|ultra[\s_-]?light|extra[\s_-]?bold|ultra[\s_-]?bold|semi[\s_-]?bold|demi[\s_-]?bold|thin|light|regular|normal|book|medium|bold|heavy|black|italic|oblique|webfont|web|variable|trial|vf|woff2?|otf|ttf)$/i;
function cleanFontName(value) {
  let name = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    // Quotes of any kind around a name, escaped or not.
    .replace(
      /^[\s'"\\\u2018\u2019\u201c\u201d\u00ab\u00bb]+|[\s'"\\\u2018\u2019\u201c\u201d\u00ab\u00bb]+$/g,
      "",
    )
    .replace(/^__/, "")
    .replace(/_[a-f0-9]{6,}$/i, "")
    // Trial and unlicensed builds name the same family.
    .replace(/(?:^|[\s_-])(?:trial|unlicensed)(?=$|[\s_-])/gi, " ")
    // Builders number uploaded fonts (custom_157067).
    .replace(/^custom[\s_-]?\d+$/i, "custom")
    .replace(/\s+/g, " ")
    .trim();
  if (systemFonts.has(key(name.replace(/^\./, "")))) return "";
  if (
    /copyright|use only|respect copyright|derived font|font ?awesome|material ?icons|icomoon|glyphicons/i.test(
      name,
    )
  )
    return "";
  for (let i = 0; i < 10; i++) {
    const canonical = aliases.get(key(name)) ?? families.get(key(name));
    if (canonical) return canonical;
    const next = name
      .replace(suffix, "")
      .replace(/[\s_-]+[1-9]00$/, "")
      .trim();
    if (next === name) break;
    name = next;
  }
  if (!/[\p{L}]/u.test(name) || systemFonts.has(key(name))) return "";
  return (
    name
      // Dinamo's families start with ABC, often glued on (ABCArizonaFlare).
      .replace(/^abc(?=[a-z]{3})/i, "ABC ")
      // and sometimes spelled out letter by letter (A-B-C-Laica).
      .replace(/^a[\s_-]b[\s_-]c(?=[\s_-])/i, "ABC")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .map((word) =>
        foundryPrefixes.has(word.toUpperCase())
          ? word.toUpperCase()
          : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
      )
      .join(" ")
  );
}
// The family a font name belongs to, spelt the way the catalog spells it.
export function canonicalFontName(value) {
  const name = cleanFontName(value);
  if (!name) return "";
  const known = (n) =>
    aliases.get(key(n)) ?? prefixed.get(key(n)) ?? families.get(key(n));
  // Readymag puts its own prefix before a family it hosts (rm-graphik).
  const hosted = name.match(/^rm (.{3,})$/i)?.[1];
  const base = family(hosted && known(family(hosted)) ? hosted : name);
  return known(base) ?? base;
}
export function canonicalFontNames(values) {
  const result = new Map();
  for (const value of values ?? []) {
    const name = canonicalFontName(value);
    if (name) result.set(key(name), name);
  }
  return [...result.values()];
}
