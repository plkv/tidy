// Tidy's face: a bookmark with eyes, drawn with Open Bot Avatar (MIT,
// public/licenses/open-bot-avatar.txt). The sidebar animates it; the favicon
// and the extension icons are built from it by scripts/build-brand-icons.mjs.
export const brandAvatar = {
  version: 1,
  id: "bookmark",
  name: "Bookmark",
  body: {
    path: "M30 12L70 12C74.5 12 78 15.5 78 20L78 84C78 87.5 74.5 89.5 71.5 87.5L52.5 72.5C51 71.4 49 71.4 47.5 72.5L28.5 87.5C25.5 89.5 22 87.5 22 84L22 20C22 15.5 25.5 12 30 12Z",
  },
  eyes: { x: 50, y: 38, spacing: 17, scale: 1.15 },
};

// Icon colours: the ink of each theme (src/design-system/tokens.css).
export const brandInk = { light: "#0d0d0d", dark: "#ededed" };
