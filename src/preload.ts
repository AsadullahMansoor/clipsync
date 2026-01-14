import { contextBridge, ipcRenderer as ipc } from "electron";
import type { Clip } from "./store";
const api = {
  read: (): Promise<{ clips: Clip[]; enabled: boolean; shortcut: boolean }> =>
    ipc.invoke("read"),
  save: (clip: Clip): Promise<number> => ipc.invoke("save", clip),
  remove: (id: number): Promise<void> => ipc.invoke("remove", id),
  copy: (text: string): Promise<void> => ipc.invoke("copy", text),
  capture: (on: boolean): Promise<void> => ipc.invoke("capture", on),
  listen: (cb: (focus: boolean) => void) => {
    const handler = (_: unknown, focus: boolean) => cb(focus);
    ipc.on("change", handler);
    return () => {
      ipc.off("change", handler);
    };
  },
};
contextBridge.exposeInMainWorld("clips", api);
declare global {
  interface Window {
    clips: typeof api;
  }
}
