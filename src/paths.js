const { IMAGE_EXTENSIONS, READABLE_SOURCE_EXTENSIONS } = require("./constants");

function normalizeSlashes(rawPath) {
  return String(rawPath || "").replace(/\\/g, "/").trim();
}

function normalizeVaultPath(rawPath) {
  const parts = normalizeSlashes(rawPath).split("/");
  const stack = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join("/");
}

function getExtension(filePath) {
  const base = normalizeSlashes(filePath).split("/").pop() || "";
  const dotIndex = base.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === base.length - 1) return "";
  return base.slice(dotIndex + 1).toLowerCase();
}

function getBasename(filePath) {
  return normalizeSlashes(filePath).split("/").pop() || filePath;
}

function getDirname(filePath) {
  const clean = normalizeSlashes(filePath);
  const idx = clean.lastIndexOf("/");
  return idx === -1 ? "" : clean.slice(0, idx);
}

function isImagePath(filePath) {
  return IMAGE_EXTENSIONS.has(getExtension(filePath));
}

function isNotePath(filePath) {
  return normalizeSlashes(filePath).toLowerCase().endsWith(".md");
}

function isReadableSourcePath(filePath) {
  return READABLE_SOURCE_EXTENSIONS.has(getExtension(filePath));
}


function parseExcludedFolders(rawText) {
  return String(rawText || "")
    .split(",")
    .map((segment) => normalizeVaultPath(segment.trim().replace(/^\/+|\/+$/g, "")))
    .filter(Boolean);
}

function isPathInExcludedFolder(filePath, excludedFolders) {
  if (!excludedFolders || excludedFolders.length === 0) return false;
  const lower = filePath.toLowerCase();
  return excludedFolders.some((folder) => {
    const fl = folder.toLowerCase();
    return lower === fl || lower.startsWith(`${fl}/`);
  });
}

function buildLinkInsertionSyntax(filePath) {
  if (isImagePath(filePath)) {
    return `![[${filePath}]]`;
  }
  if (isNotePath(filePath)) {
    return `[[${filePath.replace(/\.md$/i, "")}]]`;
  }
  return `[[${filePath}]]`;
}

module.exports = {
  normalizeSlashes,
  normalizeVaultPath,
  getExtension,
  getBasename,
  getDirname,
  isImagePath,
  isNotePath,
  isReadableSourcePath,
  parseExcludedFolders,
  isPathInExcludedFolder,
  buildLinkInsertionSyntax,
};
