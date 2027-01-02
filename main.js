/* Built from src/ via scripts/build.mjs — zero runtime dependencies. */
(function () {
  const __modules = {
  "constants.js": function (module, exports, require) {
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

  },
  "index.js": function (module, exports, require) {
module.exports = require("./plugin");

  },
  "paths.js": function (module, exports, require) {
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

  },
  "plugin.js": function (module, exports, require) {
const {
  ORPHAN_FINDER_SPRITE,
  DEFAULT_REPORT_PATH,
  READ_BATCH_SIZE,
  PAGE_SIZE,
} = require("./constants");
const {
  normalizeVaultPath,
  getExtension,
  isImagePath,
  isNotePath,
  isReadableSourcePath,
  parseExcludedFolders,
  isPathInExcludedFolder,
  buildLinkInsertionSyntax,
} = require("./paths");
const {
  extractSourceReferences,
  buildVaultLookupIndex,
  resolveReferenceToVaultPaths,
} = require("./references");

class OrphanFinderPlugin extends DavinciPlugin {
  constructor(manifest, context) {
    super(manifest, context);
    this.excludedFoldersRaw = "";
    this.isolatedNotesOnly = false;
    this.includeNonNoteFiles = true;
    this.reportPath = DEFAULT_REPORT_PATH;
    this.showStatusBar = true;

    this.totalScannedCount = 0;
    this.orphanFiles = [];
    this.orphanImages = [];
    this.searchQuery = "";
    this.activeFilter = "all"; // "all" | "files" | "images"
    this.selectedPaths = new Set();
    this.pendingDeletePath = null;
    this.confirmingBulkDelete = false;
    this.filesLimit = PAGE_SIZE;
    this.imagesLimit = PAGE_SIZE;
    this.statusMessage = "Click Scan Vault to find orphaned files and images.";
    this.unregisterStatusBar = null;
  }

  async onload() {
    await this.loadPreferences();

    this.settings.addTab({
      id: "orphan-finder-settings",
      title: "Orphan Finder",
      fields: [
        {
          key: "excludedFolders",
          type: "text",
          label: "Excluded folders (comma-separated, e.g. Templates, Daily)",
          defaultValue: "",
        },
        {
          key: "isolatedNotesOnly",
          type: "boolean",
          label: "Isolated notes only (require 0 incoming AND 0 outgoing links)",
          defaultValue: false,
        },
        {
          key: "includeNonNoteFiles",
          type: "boolean",
          label: "Include unreferenced PDFs, media, canvas & drawings in Orphaned Files",
          defaultValue: true,
        },
        {
          key: "reportPath",
          type: "text",
          label: "Vault path for exported Markdown report",
          defaultValue: DEFAULT_REPORT_PATH,
        },
        {
          key: "showStatusBar",
          type: "boolean",
          label: "Show orphan count in status bar",
          defaultValue: true,
        },
      ],
    });

    this.workspace.registerView({
      id: "orphan-finder",
      name: "Orphan Finder",
      render: () => this.renderView(),
      onEvent: (event) => this.handleEvent(event),
    });

    this.commands.register({
      id: "orphan-finder:open",
      title: "Open Orphan Finder",
      callback: async () => {
        await this.scanVault();
        this.workspace.openLeaf("orphan-finder");
      },
    });

    this.commands.register({
      id: "orphan-finder:scan",
      title: "Orphan Finder: Scan Vault for Orphaned Files & Images",
      callback: async () => {
        await this.scanVault();
        this.workspace.openLeaf("orphan-finder");
      },
    });

    this.commands.register({
      id: "orphan-finder:export-report",
      title: "Orphan Finder: Export Orphan Report to Vault",
      callback: async () => {
        await this.scanVault();
        await this.exportReportToVault();
        this.workspace.openLeaf("orphan-finder");
      },
    });

    this.workspace.registerRailIcon({
      id: "orphan-finder-rail",
      label: "Orphan Finder",
      tooltip: "Find Orphaned Files & Images",
      icon: "search",
      sprite: ORPHAN_FINDER_SPRITE,
      viewId: "orphan-finder",
      commandId: "orphan-finder:open",
    });

    await this.scanVault();
  }

  async onunload() {
    if (this.unregisterStatusBar) {
      this.unregisterStatusBar();
      this.unregisterStatusBar = null;
    }
  }

  async loadPreferences() {
    const data = await this.loadData();
    this.excludedFoldersRaw =
      typeof data?.excludedFolders === "string" ? data.excludedFolders : "";
    if (typeof data?.isolatedNotesOnly === "boolean") {
      this.isolatedNotesOnly = data.isolatedNotesOnly;
    }
    if (typeof data?.includeNonNoteFiles === "boolean") {
      this.includeNonNoteFiles = data.includeNonNoteFiles;
    }
    this.reportPath =
      typeof data?.reportPath === "string" && data.reportPath.trim()
        ? normalizeVaultPath(data.reportPath.trim())
        : DEFAULT_REPORT_PATH;
    if (typeof data?.showStatusBar === "boolean") {
      this.showStatusBar = data.showStatusBar;
    }
  }

  async persistPreferences() {
    const existing = await this.loadData();
    await this.saveData({
      ...(existing && typeof existing === "object" ? existing : {}),
      excludedFolders: this.excludedFoldersRaw,
      isolatedNotesOnly: this.isolatedNotesOnly,
      includeNonNoteFiles: this.includeNonNoteFiles,
      reportPath: this.reportPath,
      showStatusBar: this.showStatusBar,
    });
  }

  syncStatusBar() {
    if (this.unregisterStatusBar) {
      this.unregisterStatusBar();
      this.unregisterStatusBar = null;
    }
    if (!this.showStatusBar) return;

    const fileCount = this.orphanFiles.length;
    const imgCount = this.orphanImages.length;
    const total = fileCount + imgCount;
    const text =
      total === 0
        ? "Orphans: 0"
        : `Orphans: ${fileCount} file${fileCount === 1 ? "" : "s"} · ${imgCount} img${imgCount === 1 ? "" : "s"}`;

    this.unregisterStatusBar = this.workspace.registerStatusBarItem({
      id: "orphan-finder-status",
      text,
      tooltip: `${fileCount} orphaned file(s), ${imgCount} orphaned image(s) in vault`,
    });
  }

  async scanVault() {
    await this.loadPreferences();
    this.pendingDeletePath = null;
    this.confirmingBulkDelete = false;
    this.filesLimit = PAGE_SIZE;
    this.imagesLimit = PAGE_SIZE;

    let rawPaths = [];
    try {
      const listed = await this.vault.list();
      rawPaths = Array.isArray(listed)
        ? listed.map(normalizeVaultPath).filter(Boolean).sort()
        : [];
    } catch {
      rawPaths = [];
    }

    this.totalScannedCount = rawPaths.length;
    const reportPathLower = this.reportPath.toLowerCase();
    const index = buildVaultLookupIndex(rawPaths);
    const incomingCounts = new Map();
    const outgoingCounts = new Map();

    for (const p of rawPaths) {
      incomingCounts.set(p, 0);
      outgoingCounts.set(p, 0);
    }

    const readableSources = rawPaths.filter(
      (p) => isReadableSourcePath(p) && p.toLowerCase() !== reportPathLower,
    );

    for (let offset = 0; offset < readableSources.length; offset += READ_BATCH_SIZE) {
      const batch = readableSources.slice(offset, offset + READ_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async (sourcePath) => {
          try {
            const content = await this.vault.read(sourcePath);
            return {
              sourcePath,
              refs: extractSourceReferences(content, sourcePath),
            };
          } catch {
            return { sourcePath, refs: [] };
          }
        }),
      );

      for (const { sourcePath, refs } of batchResults) {
        const uniqueTargets = new Set();
        for (const ref of refs) {
          const resolvedPaths = resolveReferenceToVaultPaths(ref, sourcePath, index);
          for (const targetPath of resolvedPaths) {
            if (targetPath !== sourcePath) {
              uniqueTargets.add(targetPath);
            }
          }
        }

        outgoingCounts.set(sourcePath, uniqueTargets.size);
        for (const targetPath of uniqueTargets) {
          incomingCounts.set(targetPath, (incomingCounts.get(targetPath) || 0) + 1);

          // Protect companion .excalidraw / .excalidraw.md source when its exported .svg is embedded
          if (targetPath.toLowerCase().endsWith(".svg")) {
            const baseNoExt = targetPath.slice(0, -4).toLowerCase();
            const companionRaw = index.exactLowerToPath.get(`${baseNoExt}.excalidraw`);
            const companionMd = index.exactLowerToPath.get(`${baseNoExt}.excalidraw.md`);
            if (companionRaw && companionRaw !== sourcePath) {
              incomingCounts.set(companionRaw, (incomingCounts.get(companionRaw) || 0) + 1);
            }
            if (companionMd && companionMd !== sourcePath) {
              incomingCounts.set(companionMd, (incomingCounts.get(companionMd) || 0) + 1);
            }
          }
        }
      }
    }

    const excludedFolders = parseExcludedFolders(this.excludedFoldersRaw);
    const nextOrphanFiles = [];
    const nextOrphanImages = [];

    for (const filePath of rawPaths) {
      if (filePath.toLowerCase() === reportPathLower) continue;
      if (isPathInExcludedFolder(filePath, excludedFolders)) continue;

      const incoming = incomingCounts.get(filePath) || 0;
      if (incoming > 0) continue;

      const ext = getExtension(filePath).toUpperCase() || "FILE";
      if (isImagePath(filePath)) {
        nextOrphanImages.push({
          path: filePath,
          ext,
        });
      } else {
        const isNote = isNotePath(filePath);
        if (!isNote && !this.includeNonNoteFiles) continue;
        const outgoing = outgoingCounts.get(filePath) || 0;
        if (isNote && this.isolatedNotesOnly && outgoing > 0) continue;
        nextOrphanFiles.push({
          path: filePath,
          ext,
          isNote,
          outgoing,
        });
      }
    }

    this.orphanFiles = nextOrphanFiles;
    this.orphanImages = nextOrphanImages;

    const validOrphanSet = new Set([
      ...nextOrphanFiles.map((item) => item.path),
      ...nextOrphanImages.map((item) => item.path),
    ]);
    for (const selected of Array.from(this.selectedPaths)) {
      if (!validOrphanSet.has(selected)) {
        this.selectedPaths.delete(selected);
      }
    }

    const excludedSuffix =
      excludedFolders.length > 0
        ? ` · excluding ${excludedFolders.join(", ")}`
        : "";
    this.statusMessage = `Scanned ${this.totalScannedCount} vault file${this.totalScannedCount === 1 ? "" : "s"} · ${this.orphanFiles.length} orphaned file${this.orphanFiles.length === 1 ? "" : "s"} · ${this.orphanImages.length} orphaned image${this.orphanImages.length === 1 ? "" : "s"}${excludedSuffix}`;
    this.syncStatusBar();
  }

  getFilteredLists() {
    const query = this.searchQuery.trim().toLowerCase();
    const matchQuery = (item) =>
      !query || item.path.toLowerCase().includes(query);

    const files = this.orphanFiles.filter(matchQuery);
    const images = this.orphanImages.filter(matchQuery);
    return { files, images };
  }

  getVisiblePaths() {
    const { files, images } = this.getFilteredLists();
    const paths = [];
    if (this.activeFilter === "all" || this.activeFilter === "files") {
      for (const f of files) paths.push(f.path);
    }
    if (this.activeFilter === "all" || this.activeFilter === "images") {
      for (const img of images) paths.push(img.path);
    }
    return paths;
  }

  async insertReferenceInActiveNote(filePath) {
    const snippet = buildLinkInsertionSyntax(filePath);
    try {
      await this.editor.insertText(snippet);
      await this.scanVault();
      this.statusMessage = `Inserted ${snippet} into active note and rescanned vault.`;
    } catch {
      this.statusMessage = `Open a Markdown note in the editor first to insert ${snippet}.`;
    }
  }

  async deleteSinglePath(filePath) {
    try {
      await this.vault.delete(filePath);
      this.selectedPaths.delete(filePath);
      this.pendingDeletePath = null;
      await this.scanVault();
      this.statusMessage = `Deleted ${filePath} from vault.`;
    } catch (err) {
      this.pendingDeletePath = null;
      this.statusMessage = `Could not delete ${filePath}: ${err && err.message ? err.message : "delete failed"}`;
    }
  }

  async deleteSelectedPaths() {
    const targets = Array.from(this.selectedPaths);
    if (targets.length === 0) {
      this.confirmingBulkDelete = false;
      return;
    }
    let deletedCount = 0;
    for (const targetPath of targets) {
      try {
        await this.vault.delete(targetPath);
        this.selectedPaths.delete(targetPath);
        deletedCount += 1;
      } catch {
        // Keep failed path selected so the user sees what remained
      }
    }
    this.confirmingBulkDelete = false;
    await this.scanVault();
    this.statusMessage = `Deleted ${deletedCount} orphaned item${deletedCount === 1 ? "" : "s"} from vault.`;
  }

  async exportReportToVault() {
    const targetReportPath = this.reportPath || DEFAULT_REPORT_PATH;
    const modeLabel = this.isolatedNotesOnly
      ? "Isolated orphans (0 incoming & 0 outgoing links)"
      : "Unlinked orphans (0 incoming links)";
    const lines = [
      "# Vault Orphan Report",
      "",
      `- **Vault files scanned**: ${this.totalScannedCount}`,
      `- **Detection mode**: ${modeLabel}`,
      `- **Orphaned files**: ${this.orphanFiles.length}`,
      `- **Orphaned images**: ${this.orphanImages.length}`,
      "",
      `## Orphaned Files (${this.orphanFiles.length})`,
      "",
    ];

    if (this.orphanFiles.length === 0) {
      lines.push("_No orphaned files found._", "");
    } else {
      for (const item of this.orphanFiles) {
        const link = buildLinkInsertionSyntax(item.path);
        const detail = item.isNote
          ? `0 in · ${item.outgoing} out`
          : item.ext;
        lines.push(`- [ ] ${link} — \`${item.path}\` (${detail})`);
      }
      lines.push("");
    }

    lines.push(`## Orphaned Images (${this.orphanImages.length})`, "");
    if (this.orphanImages.length === 0) {
      lines.push("_No orphaned images found._", "");
    } else {
      for (const img of this.orphanImages) {
        lines.push(`- [ ] \`${img.path}\` (${img.ext})`);
      }
      lines.push("");
    }

    await this.vault.write(targetReportPath, `${lines.join("\n")}\n`);
    this.statusMessage = `Exported orphan report to ${targetReportPath}.`;
  }

  renderOrphanRow(item, isImage) {
    const isChecked = this.selectedPaths.has(item.path);
    const meta = isImage
      ? item.ext
      : item.isNote
        ? `0 in · ${item.outgoing} out`
        : item.ext;
    const isConfirmingThis = this.pendingDeletePath === item.path;

    const actions = [
      {
        type: "button",
        id: `insert:${item.path}`,
        label: isImage ? "Embed" : "Link",
        variant: "ghost",
      },
    ];

    if (isConfirmingThis) {
      actions.push(
        {
          type: "button",
          id: `confirm-delete:${item.path}`,
          label: "Confirm",
          variant: "danger",
        },
        {
          type: "button",
          id: "cancel-delete",
          label: "Cancel",
          variant: "ghost",
        },
      );
    } else {
      actions.push({
        type: "button",
        id: `ask-delete:${item.path}`,
        label: "Delete",
        variant: "danger",
      });
    }

    return {
      type: "stack",
      layout: "horizontal",
      children: [
        {
          type: "checkbox",
          id: `select:${item.path}`,
          label: `${item.path}  (${meta})`,
          checked: isChecked,
        },
        ...actions,
      ],
    };
  }

  renderFilesSection(files) {
    const shown = files.slice(0, this.filesLimit);
    const remaining = files.length - shown.length;
    const children =
      shown.length === 0
        ? [
            {
              type: "text",
              variant: "muted",
              text: this.searchQuery.trim()
                ? "No orphaned files match your filter."
                : "No orphaned files in vault.",
            },
          ]
        : shown.map((item) => this.renderOrphanRow(item, false));

    if (remaining > 0) {
      children.push({
        type: "button",
        id: "show-more-files",
        label: `Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining} remaining)`,
        variant: "ghost",
      });
    }

    return {
      type: "stack",
      layout: "vertical",
      title: `Orphaned Files (${files.length})`,
      children,
    };
  }

  renderImagesSection(images) {
    const shown = images.slice(0, this.imagesLimit);
    const remaining = images.length - shown.length;
    const children =
      shown.length === 0
        ? [
            {
              type: "text",
              variant: "muted",
              text: this.searchQuery.trim()
                ? "No orphaned images match your filter."
                : "No orphaned images in vault.",
            },
          ]
        : shown.map((img) => this.renderOrphanRow(img, true));

    if (remaining > 0) {
      children.push({
        type: "button",
        id: "show-more-images",
        label: `Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining} remaining)`,
        variant: "ghost",
      });
    }

    return {
      type: "stack",
      layout: "vertical",
      title: `Orphaned Images (${images.length})`,
      children,
    };
  }

  renderView() {
    const { files, images } = this.getFilteredLists();
    const totalOrphans = this.orphanFiles.length + this.orphanImages.length;
    const visiblePaths = this.getVisiblePaths();
    const allVisibleSelected =
      visiblePaths.length > 0 &&
      visiblePaths.every((p) => this.selectedPaths.has(p));
    const selectedCount = this.selectedPaths.size;

    const toolbar = {
      type: "stack",
      layout: "horizontal",
      children: [
        {
          type: "input",
          id: "search-query",
          value: this.searchQuery,
          placeholder: "Filter orphaned files & images by path...",
        },
        {
          type: "button",
          id: "filter:all",
          label: `All (${files.length + images.length})`,
          variant: this.activeFilter === "all" ? "primary" : "ghost",
        },
        {
          type: "button",
          id: "filter:files",
          label: `Files (${files.length})`,
          variant: this.activeFilter === "files" ? "primary" : "ghost",
        },
        {
          type: "button",
          id: "filter:images",
          label: `Images (${images.length})`,
          variant: this.activeFilter === "images" ? "primary" : "ghost",
        },
        {
          type: "button",
          id: "toggle-isolated-mode",
          label: this.isolatedNotesOnly
            ? "Mode: Isolated (0 In / 0 Out)"
            : "Mode: No Backlinks",
          variant: "ghost",
        },
        {
          type: "button",
          id: "scan-vault",
          label: "Scan Vault",
          variant: "primary",
        },
        {
          type: "button",
          id: "export-report",
          label: "Export Report",
          variant: "ghost",
          disabled: totalOrphans === 0,
        },
      ],
    };

    const bulkControls = [
      {
        type: "text",
        variant: "muted",
        text: this.statusMessage,
      },
    ];

    if (visiblePaths.length > 0 || selectedCount > 0) {
      bulkControls.push({
        type: "button",
        id: allVisibleSelected ? "clear-selection" : "select-all-visible",
        label: allVisibleSelected ? "Clear Selection" : "Select All Visible",
        variant: "ghost",
      });

      if (this.confirmingBulkDelete && selectedCount > 0) {
        bulkControls.push(
          {
            type: "button",
            id: "confirm-bulk-delete",
            label: `Confirm Delete (${selectedCount})`,
            variant: "danger",
          },
          {
            type: "button",
            id: "cancel-bulk-delete",
            label: "Cancel",
            variant: "ghost",
          },
        );
      } else {
        bulkControls.push({
          type: "button",
          id: "ask-bulk-delete",
          label:
            selectedCount > 0
              ? `Delete Selected (${selectedCount})`
              : "Delete Selected",
          variant: "danger",
          disabled: selectedCount === 0,
        });
      }
    }

    const statusRow = {
      type: "stack",
      layout: "horizontal",
      children: bulkControls,
    };

    let resultsNode;
    if (this.activeFilter === "files") {
      resultsNode = this.renderFilesSection(files);
    } else if (this.activeFilter === "images") {
      resultsNode = this.renderImagesSection(images);
    } else {
      resultsNode = {
        type: "stack",
        layout: "grid",
        children: [
          this.renderFilesSection(files),
          this.renderImagesSection(images),
        ],
      };
    }

    return {
      type: "stack",
      layout: "vertical",
      children: [toolbar, statusRow, resultsNode],
    };
  }

  async handleEvent(event) {
    if (event.type === "input" && event.targetId === "search-query") {
      this.searchQuery = event.value;
      this.filesLimit = PAGE_SIZE;
      this.imagesLimit = PAGE_SIZE;
      return this.renderView();
    }

    if (event.type === "toggle" && event.targetId.startsWith("select:")) {
      const targetPath = event.targetId.slice("select:".length);
      if (event.checked) {
        this.selectedPaths.add(targetPath);
      } else {
        this.selectedPaths.delete(targetPath);
      }
      this.confirmingBulkDelete = false;
      return this.renderView();
    }

    if (event.type === "click") {
      const id = event.targetId;
      if (id === "scan-vault") {
        await this.scanVault();
      } else if (id === "filter:all") {
        this.activeFilter = "all";
      } else if (id === "filter:files") {
        this.activeFilter = "files";
      } else if (id === "filter:images") {
        this.activeFilter = "images";
      } else if (id === "toggle-isolated-mode") {
        this.isolatedNotesOnly = !this.isolatedNotesOnly;
        await this.persistPreferences();
        await this.scanVault();
      } else if (id === "export-report") {
        await this.exportReportToVault();
      } else if (id === "show-more-files") {
        this.filesLimit += PAGE_SIZE;
      } else if (id === "show-more-images") {
        this.imagesLimit += PAGE_SIZE;
      } else if (id === "select-all-visible") {
        for (const p of this.getVisiblePaths()) {
          this.selectedPaths.add(p);
        }
        this.confirmingBulkDelete = false;
      } else if (id === "clear-selection") {
        this.selectedPaths.clear();
        this.confirmingBulkDelete = false;
      } else if (id === "ask-bulk-delete") {
        if (this.selectedPaths.size > 0) {
          this.confirmingBulkDelete = true;
          this.pendingDeletePath = null;
        }
      } else if (id === "cancel-bulk-delete") {
        this.confirmingBulkDelete = false;
      } else if (id === "confirm-bulk-delete") {
        await this.deleteSelectedPaths();
      } else if (id.startsWith("insert:")) {
        const targetPath = id.slice("insert:".length);
        await this.insertReferenceInActiveNote(targetPath);
      } else if (id.startsWith("ask-delete:")) {
        this.pendingDeletePath = id.slice("ask-delete:".length);
        this.confirmingBulkDelete = false;
      } else if (id === "cancel-delete") {
        this.pendingDeletePath = null;
      } else if (id.startsWith("confirm-delete:")) {
        const targetPath = id.slice("confirm-delete:".length);
        await this.deleteSinglePath(targetPath);
      }
    }

    return this.renderView();
  }
}



module.exports = OrphanFinderPlugin;

  },
  "references.js": function (module, exports, require) {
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

  }
  };
  const __cache = {};
  function __require(id) {
    const key = String(id).startsWith("./") ? String(id).slice(2) : String(id);
    const resolved = __modules[key]
      ? key
      : __modules[key + ".js"]
        ? key + ".js"
        : key;
    if (__cache[resolved]) return __cache[resolved].exports;
    const fn = __modules[resolved];
    if (!fn) throw new Error("Missing plugin module: " + id);
    const mod = { exports: {} };
    __cache[resolved] = mod;
    fn(mod, mod.exports, __require);
    return mod.exports;
  }
  module.exports = __require("index.js");
})();
