import test from "node:test";
import assert from "node:assert/strict";
import { canonicalFontNames, canonicalFontName } from "../shared/font-names.js";
test("font aliases, weight names and Web labels resolve to a single family", () => {
  assert.deepEqual(
    canonicalFontNames([
      "Ppneuemontreal",
      "PP Neue Montreal",
      "PP Neue Montreal Semibold",
      "PP Neue Montreal Web Medium",
      "PPNeueMontrealWeb",
      "Switzer Medium",
      "Switzer Semibold",
      "Switzer Regular",
    ]),
    ["PP Neue Montreal", "Switzer"],
  );
  assert.equal(canonicalFontName("Inter Webfont SemiBold"), "Inter");
});

test("punctuation-only font names are ignored", () =>
  assert.deepEqual(canonicalFontNames([".", " ", "---", "300", "Inter"]), [
    "Inter",
  ]));

test("families merge casing, spacing, CSS hashes, weights and optical sizes while preserving actual editions", () => {
  assert.deepEqual(
    canonicalFontNames([
      "Suisseintl Medium",
      "Suisse Int’l",
      "Suisse Intl",
      "abcdiatype",
      "ABC Diatype",
      "__Inter_aaf875",
      "Inter Variable",
      "ManropeExtraLight",
      "Manrope",
      "HelveticaNowDisplay",
      "Helvetica Now Display",
      "Inter Display",
      "Arial Black",
      "Archivo Black",
      "Titillium Web",
    ]),
    [
      "Suisse Intl",
      "ABC Diatype",
      "Inter",
      "Manrope",
      "Helvetica Now",
      "Arial Black",
      "Archivo Black",
      "Titillium Web",
    ],
  );
  assert.equal(canonicalFontName("Spezia Web SemiBold"), "Spezia");
  assert.equal(canonicalFontName("TWK Lausanne Pan 300"), "TWK Lausanne Pan");
  assert.equal(canonicalFontName("Copyright 2024 foundry"), "");
});

test("ABC and other foundry prefixes stay apart and in capitals, quotes go", () => {
  assert.equal(canonicalFontName("ABCArizonaFlare"), "ABC Arizona Flare");
  assert.equal(
    canonicalFontName("Abcmonument Grotesk"),
    "ABC Monument Grotesk",
  );
  assert.equal(canonicalFontName('"ABC Diatype"'), "ABC Diatype");
  assert.equal(canonicalFontName("“Inter Display”"), "Inter");
  assert.equal(canonicalFontName("PPNeueMontreal-Medium"), "PP Neue Montreal");
  assert.equal(canonicalFontName("A-B-C-Laica"), "ABC Laica");
});

test("cuts of one family fold into it, other designs stay apart", () => {
  const cases = {
    "Neue Haas Grotesk Display Pro": "Neue Haas Grotesk",
    "Haas Grot Disp 65": "Neue Haas Grotesk",
    "TWK Lausanne 650": "TWK Lausanne",
    "Lausanne 450": "TWK Lausanne",
    "Neue Montreal": "PP Neue Montreal",
    Diatype: "ABC Diatype",
    "Dm Sans 9pt": "DM Sans",
    "Ibm Plex Mono": "IBM Plex Mono",
    "Rm Graphik": "Graphik",
    "Aeonik Pro": "Aeonik",
    "Helvetica Neue Lt Pro": "Helvetica Neue",
    "Source Sans Pro": "Source Sans",
    "Source Sans 3": "Source Sans",
    "Söhne Kräftig": "Söhne",
    "Inter 18pt": "Inter",
    "Universal Sans Display 540": "Universal Sans",
    "Geist Mono": "Geist Mono",
    "Inter Tight": "Inter Tight",
    "Helvetica Neue": "Helvetica Neue",
    "Playfair Display": "Playfair Display",
    "Crimson Text": "Crimson Text",
    "Ots Derived Font": "",
  };
  for (const [raw, family] of Object.entries(cases))
    assert.equal(canonicalFontName(raw), family, raw);
});
