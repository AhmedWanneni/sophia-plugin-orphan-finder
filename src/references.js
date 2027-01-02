const {
  normalizeSlashes,
  normalizeVaultPath,
  getExtension,
  getBasename,
  getDirname,
} = require("./paths");

function safeDecodeUri(value) {
  if (!value || !value.includes("%")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isExternalOrAnchorTarget(raw) {
  if (!raw || raw.startsWith("#")) return true;
  return /^(?:https?:|mailto:|tel:|data:|blob:|app:|sophia:|davinci:|javascript:|file:)/i.test(
    raw,
  );
}

function cleanRawLinkTarget(rawTarget, isWikilink) {
  let target = String(rawTarget || "").trim();
  if (!target) return "";

  if (target.startsWith("<") && target.endsWith(">")) {
    target = target.slice(1, -1).trim();
  }
  if (
    (target.startsWith('"') && target.endsWith('"')) ||
    (target.startsWith("'") && target.endsWith("'"))
  ) {
    target = target.slice(1, -1).trim();
  }

  if (isWikilink) {
    const pipeIdx = target.indexOf("|");
    if (pipeIdx !== -1) {
      target = target.slice(0, pipeIdx).trim();
    }
  }

  if (isExternalOrAnchorTarget(target)) return "";

  const hashIdx = target.indexOf("#");
  if (hashIdx !== -1) {
    target = target.slice(0, hashIdx).trim();
  }
  const queryIdx = target.indexOf("?");
  if (queryIdx !== -1) {
    target = target.slice(0, queryIdx).trim();
  }

  target = safeDecodeUri(target).replace(/\\/g, "/").trim();
  if (!target || isExternalOrAnchorTarget(target)) return "";
  return target;
}

function splitFrontmatter(markdown) {
  const text = String(markdown || "");
  if (!text.startsWith("---")) {
    return { frontmatter: "", body: text };
  }
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { frontmatter: "", body: text };
  }
  return {
    frontmatter: match[1] || "",
    body: text.slice(match[0].length),
  };
}

function maskCodeRegions(markdownBody) {
  return String(markdownBody || "")
    .replace(/```[\s\S]*?```/g, (block) => " ".repeat(block.length))
    .replace(/~~~[\s\S]*?~~~/g, (block) => " ".repeat(block.length))
    .replace(/`[^`\n]+`/g, (span) => " ".repeat(span.length));
}

function extractMarkdownReferences(rawMarkdown) {
  const refs = [];
  const { frontmatter, body } = splitFrontmatter(rawMarkdown);

  if (frontmatter) {
    for (const m of frontmatter.matchAll(/!?\[\[([^\]]+)\]\]/g)) {
      const cleaned = cleanRawLinkTarget(m[1], true);
      if (cleaned) refs.push({ target: cleaned, kind: "wikilink" });
    }
    for (const line of frontmatter.split(/\r?\n/)) {
      const kv = line.match(/^\s*(?:-\s+|[A-Za-z0-9_-]+\s*:\s*)(.+?)\s*$/);
      if (!kv) continue;
      const val = kv[1].trim().replace(/^["']|["']$/g, "").trim();
      if (
        val &&
        !val.includes("[[") &&
        (val.includes("/") || /\.[A-Za-z0-9]{2,10}$/.test(val))
      ) {
        const cleaned = cleanRawLinkTarget(val, false);
        if (cleaned) refs.push({ target: cleaned, kind: "path" });
      }
    }
  }

  const masked = maskCodeRegions(body);

  for (const m of masked.matchAll(/!?\[\[([^\]]+)\]\]/g)) {
    const cleaned = cleanRawLinkTarget(m[1], true);
    if (cleaned) refs.push({ target: cleaned, kind: "wikilink" });
  }

  const mdLinkPattern =
    /!?\[[^\]]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  for (const m of masked.matchAll(mdLinkPattern)) {
    const cleaned = cleanRawLinkTarget(m[1], false);
    if (cleaned) refs.push({ target: cleaned, kind: "markdown" });
  }

  const refDefPattern = /^\s*\[[^\]]+\]:\s*(<[^>\n]+>|\S+)/gm;
  for (const m of masked.matchAll(refDefPattern)) {
    const cleaned = cleanRawLinkTarget(m[1], false);
    if (cleaned) refs.push({ target: cleaned, kind: "markdown" });
  }

  const htmlAttrPattern =
    /<(?:img|audio|video|source|iframe|embed|a)\b[^>]*?\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi;
  for (const m of masked.matchAll(htmlAttrPattern)) {
    const cleaned = cleanRawLinkTarget(m[1], false);
    if (cleaned) refs.push({ target: cleaned, kind: "markdown" });
  }

  return refs;
}

function collectJsonReferences(node, refs, depth) {
  if (depth > 8 || node === null || node === undefined) return;
  if (typeof node === "string") {
    const trimmed = node.trim();
    if (!trimmed) return;
    if (trimmed.includes("[[") || trimmed.includes("](") || trimmed.includes("<img")) {
      for (const r of extractMarkdownReferences(trimmed)) {
        refs.push(r);
      }
    }
    if (
      !trimmed.includes("\n") &&
      trimmed.length <= 260 &&
      (trimmed.includes("/") || /\.[A-Za-z0-9]{2,10}$/.test(trimmed))
    ) {
      const cleaned = cleanRawLinkTarget(trimmed, false);
      if (cleaned) refs.push({ target: cleaned, kind: "path" });
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonReferences(item, refs, depth + 1);
    }
    return;
  }
  if (typeof node === "object") {
    for (const [key, val] of Object.entries(node)) {
      if (key === "points" || key === "appState") continue;
      collectJsonReferences(val, refs, depth + 1);
    }
  }
}

function extractSourceReferences(content, sourcePath) {
  const lower = sourcePath.toLowerCase();
  if (lower.endsWith(".canvas") || lower.endsWith(".gallery") || lower.endsWith(".excalidraw")) {
    try {
      const parsed = JSON.parse(content);
      const refs = [];
      collectJsonReferences(parsed, refs, 0);
      return refs;
    } catch {
      return extractMarkdownReferences(content);
    }
  }

  const refs = extractMarkdownReferences(content);
  if (lower.endsWith(".excalidraw.md")) {
    const fenced = String(content || "").match(/```(?:json|excalidraw)\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      try {
        collectJsonReferences(JSON.parse(fenced[1]), refs, 0);
      } catch {
        // Ignore malformed embedded scene JSON
      }
    }
  }
  return refs;
}

function buildVaultLookupIndex(allPaths) {
  const exactLowerToPath = new Map();
  const basenameLowerToPaths = new Map();
  const stemLowerToPaths = new Map();

  const pushMapItem = (map, key, val) => {
    const list = map.get(key);
    if (list) {
      if (!list.includes(val)) list.push(val);
    } else {
      map.set(key, [val]);
    }
  };

  for (const p of allPaths) {
    const lower = p.toLowerCase();
    exactLowerToPath.set(lower, p);

    const base = getBasename(p);
    const baseLower = base.toLowerCase();
    pushMapItem(basenameLowerToPaths, baseLower, p);

    if (baseLower.endsWith(".excalidraw.md")) {
      pushMapItem(stemLowerToPaths, baseLower.slice(0, -3), p);
      pushMapItem(stemLowerToPaths, baseLower.slice(0, -".excalidraw.md".length), p);
    } else if (baseLower.endsWith(".md")) {
      pushMapItem(stemLowerToPaths, baseLower.slice(0, -3), p);
    }
  }

  return {
    allPaths,
    exactLowerToPath,
    basenameLowerToPaths,
    stemLowerToPaths,
  };
}

function resolveReferenceToVaultPaths(ref, sourcePath, index) {
  const raw = ref.target;
  if (!raw) return [];

  const isRootAnchored = raw.startsWith("/");
  const stripped = raw.replace(/^\/+/, "");
  if (!stripped) return [];

  const sourceDir = getDirname(sourcePath);
  const candidates = [];

  if (!isRootAnchored && (raw.startsWith("./") || raw.startsWith("../") || sourceDir)) {
    const relativeJoined = normalizeVaultPath(
      sourceDir ? `${sourceDir}/${stripped}` : stripped,
    );
    if (relativeJoined) candidates.push(relativeJoined);
  }

  const rootNormalized = normalizeVaultPath(stripped);
  if (rootNormalized && !candidates.includes(rootNormalized)) {
    candidates.push(rootNormalized);
  }

  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const exact = index.exactLowerToPath.get(lower);
    if (exact) return [exact];
    const exactMd = index.exactLowerToPath.get(`${lower}.md`);
    if (exactMd) return [exactMd];
  }

  if (rootNormalized.includes("/")) {
    const suffix = `/${rootNormalized.toLowerCase()}`;
    const suffixMd = `${suffix}.md`;
    const matched = index.allPaths.filter((p) => {
      const pl = p.toLowerCase();
      return pl.endsWith(suffix) || pl.endsWith(suffixMd);
    });
    if (matched.length > 0) return matched;
  }

  const leafLower = getBasename(rootNormalized).toLowerCase();
  const byBasename = index.basenameLowerToPaths.get(leafLower);
  if (byBasename && byBasename.length > 0) {
    return byBasename;
  }

  const byStem = index.stemLowerToPaths.get(leafLower);
  if (byStem && byStem.length > 0) {
    return byStem;
  }

  return [];
}

module.exports = {
  safeDecodeUri,
  isExternalOrAnchorTarget,
  cleanRawLinkTarget,
  splitFrontmatter,
  maskCodeRegions,
  extractMarkdownReferences,
  collectJsonReferences,
  extractSourceReferences,
  buildVaultLookupIndex,
  resolveReferenceToVaultPaths,
};
