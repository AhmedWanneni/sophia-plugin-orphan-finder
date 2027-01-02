const ORPHAN_FINDER_SPRITE = {
  width: 16,
  height: 16,
  palette: {
    ".": "transparent",
    D: "#94a3b8",
    L: "#38bdf8",
    G: "#e0f2fe",
    H: "#f59e0b",
  },
  frames: [
    [
      "................",
      ".DDDDDDDD.......",
      ".D......DD......",
      ".D.DDDD..DD.....",
      ".D........D.....",
      ".D.DDD.LLLLL....",
      ".D....LLGGGLL...",
      ".D.DD.LGGGGGL...",
      ".D....LGGHGGL...",
      ".D....LLGGGLL...",
      ".D.....LLLLL....",
      ".D.........HH...",
      ".DDDDDDDD...HH..",
      ".............HH.",
      "..............H.",
      "................",
    ],
  ],
};

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "bmp",
  "ico",
  "avif",
]);

const READABLE_SOURCE_EXTENSIONS = new Set([
  "md",
  "canvas",
  "gallery",
  "excalidraw",
]);

const DEFAULT_REPORT_PATH = "Orphan Report.md";
const READ_BATCH_SIZE = 16;
const PAGE_SIZE = 50;

module.exports = {
  ORPHAN_FINDER_SPRITE,
  IMAGE_EXTENSIONS,
  READABLE_SOURCE_EXTENSIONS,
  DEFAULT_REPORT_PATH,
  READ_BATCH_SIZE,
  PAGE_SIZE,
};
