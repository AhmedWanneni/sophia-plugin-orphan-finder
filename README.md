# Orphan Finder

Find orphaned files, unlinked notes, and unreferenced images across your vault with instant filtering, link insertion, markdown reports, and safe cleanup.

- **Plugin ID**: `orphan-finder`
- **Version**: `1.0.0`
- **Minimum Sophia Version**: `0.1.0`
- **Desktop Only**: `false`
- **Registry**: [AhmedWanneni/sophia-notes-plugins](https://github.com/AhmedWanneni/sophia-notes-plugins)

## Permissions

- `ui:view`
- `commands`
- `vault:read`
- `vault:write`
- `editor:write`

## Installation

### From Sophia (Recommended)
1. Open **Settings → Community plugins → Browse Plugins**.
2. Search for **Orphan Finder** and click **Install**.

### Manual Installation
1. Download `orphan-finder.zip` from the [latest GitHub Release](https://github.com/AhmedWanneni/sophia-plugin-orphan-finder/releases/latest).
2. Extract it into `<your-vault>/.davinci/plugins/orphan-finder/` so `manifest.json` and `main.js` sit directly inside that folder.
3. Reload or enable **Orphan Finder** in **Settings → Community plugins**.

## Packaging

```bash
node --check main.js
zip -q "orphan-finder.zip" manifest.json main.js
```

## License

MIT
