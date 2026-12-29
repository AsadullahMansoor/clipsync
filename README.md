# ClipSync

A local clipboard manager and snippet organizer for Windows and Linux.

## Test integrity

[RunParity checks](https://github.com/AsadullahMansoor/clipsync/actions/workflows/runparity-integrity.yml) compare the Node library tests against a reviewed JUnit baseline on pushes and pull requests. Packaged desktop checks remain separate. [View published runs](https://runparity.vercel.app/monitor.html#repo=AsadullahMansoor/clipsync).

On a flagged run, local MiniLM suggests explanations in the Actions summary. Successful pushes also exercise the model on an isolated, simulated rename. Only real results enter the dashboard. No cloud AI key is used. See [setup and model options](.runparity/README.md).

![ClipSync showing a TypeScript snippet, workspace filters and fuzzy search](docs/library.png)

Press **Ctrl + Shift + Space** while ClipSync is running to bring up search from another app. Type part of a title, command, snippet or workspace, use the arrow keys to select a result and press **Enter** to copy it.

## Get started

Download the Windows installer or Linux AppImage from the artifacts of a [successful desktop build](https://github.com/AsadullahMansoor/clipsync/actions/workflows/build.yml). Sign in to GitHub and extract the downloaded archive. The packages are unsigned. On Linux, mark the AppImage as executable before launching it.

- Choose **Load example clips** to explore a sample library, or **New clip** to start with your own text.
- Enter workspace names separated by commas, such as `Frontend, Backend`. Both views point to the same SQLite record. Edits and deletion apply everywhere.
- Save commands by pasting them into a Command clip. ClipSync never runs saved commands or reads shell history.
- Double-click a clip to edit it. Pin frequent snippets for quick access in **Pinned**.

## Clipboard privacy

Automatic capture starts off. To enable it, click **Capture off** and review the warning. The setting persists across launches. Click **Capturing** to pause or close the app to quit.

Captured text is stored **unencrypted** in `library.db` under Electron's user data directory. Pause before copying secrets. Pausing leaves existing history intact. Capture checks for changes every 650 ms and skips blank text, duplicates and text over 50,000 characters. Rapid changes between checks can be missed. Each capture trims the Inbox to 300 unpinned items. Pin important items or move them to another workspace.

Workspaces share one local library on the same device. There is no cloud service or account.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl + Shift + Space | Show ClipSync and focus search |
| Ctrl + K | Focus search |
| Ctrl + N | Create a clip |
| ↑ / ↓ | Navigate results |
| Enter | Copy the selected result from search |
| Esc | Dismiss a dialog or clear search |

Global shortcut availability depends on the desktop environment and other applications. Check **Shortcuts** in the sidebar for registration status.

## Development

Use Node.js 24 and npm. The first launch downloads Electron.

```sh
npm ci
npm test
npm start
```

Run `npm run build` and then `node tests/desktop.mjs` to exercise the interface with a temporary profile. This refreshes the screenshot in `docs/`. Run `npm run package -- --publish never` on the target platform to build into `release/`.

The Electron [main process](src/main.ts) owns the clipboard, global shortcut and [SQLite library](src/store.ts). A sandboxed [preload script](src/preload.ts) exposes typed IPC methods to the [React interface](src/ui.tsx). The renderer uses Fuse.js for fuzzy matching and Highlight.js for TypeScript and shell previews.


