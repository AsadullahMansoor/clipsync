import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
} from "electron";
import { join } from "node:path";
import { Library } from "./store";

if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    const library = new Library(join(app.getPath("userData"), "library.db"));
    const win = new BrowserWindow({
      width: 1320,
      height: 820,
      minWidth: 970,
      minHeight: 610,
      autoHideMenuBar: true,
      backgroundColor: "#101116",
      webPreferences: {
        preload: join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    const show = () => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.webContents.send("change", true);
    };
    app.on("second-instance", show);
    const shortcut = globalShortcut.register(
      "CommandOrControl+Shift+Space",
      show,
    );
    let last = library.enabled ? await clipboard.readText() : "";
    ipcMain.handle("read", () => ({
      clips: library.list(),
      enabled: library.enabled,
      shortcut,
    }));
    ipcMain.handle("save", (_, c) => library.save(c));
    ipcMain.handle("remove", (_, id) => library.remove(id));
    ipcMain.handle("copy", async (_, text) => {
      await clipboard.writeText(text);
      last = text;
    });
    ipcMain.handle("capture", async (_, on) => {
      last = on ? await clipboard.readText() : "";
      library.enabled = on === true;
    });
    const timer = setInterval(async () => {
      if (!library.enabled) return;
      const text = await clipboard.readText();
      if (!win.isDestroyed() && library.enabled && text !== last) {
        last = text;
        if (library.capture(text)) win.webContents.send("change", false);
      }
    }, 650);
    win.on("closed", () => {
      clearInterval(timer);
      globalShortcut.unregisterAll();
      library.db.close();
      app.quit();
    });
    win.loadFile(join(__dirname, "index.html"));
  });
