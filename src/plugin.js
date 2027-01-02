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
