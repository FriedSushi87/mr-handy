import { contextBridge, ipcRenderer } from 'electron';

/**
 * Minimal, sandboxed preload strictly for The Workshop window.
 * Exposes ONLY Workshop board IPC methods — never system execution, settings, or updater APIs.
 */
const workshopApi = {
  warRoomGetState: () => ipcRenderer.invoke('warroom:get-state'),
  warRoomList: () => ipcRenderer.invoke('warroom:list'),
  warRoomCreateBoard: (name: string) => ipcRenderer.invoke('warroom:create-board', name),
  warRoomSwitchBoard: (idOrName: string) => ipcRenderer.invoke('warroom:switch-board', idOrName),
  warRoomDeleteBoard: (id: string) => ipcRenderer.invoke('warroom:delete-board', id),
  warRoomPin: (payload: { kind?: string; title: string; content: string; boardName?: string }) =>
    ipcRenderer.invoke('warroom:pin', payload),
  warRoomMove: (id: string, x: number, y: number) =>
    ipcRenderer.invoke('warroom:move', { id, x, y }),
  warRoomResize: (id: string, w: number, h: number) =>
    ipcRenderer.invoke('warroom:resize', { id, w, h }),
  warRoomUpdateCard: (id: string, content: string, title?: string) =>
    ipcRenderer.invoke('warroom:update-card', { id, content, title }),
  warRoomExport: () => ipcRenderer.invoke('warroom:export'),
  warRoomOpenBuilds: () => ipcRenderer.invoke('warroom:open-builds'),
  warRoomRemove: (id: string) => ipcRenderer.invoke('warroom:remove', id),
  warRoomClear: (boardId?: string) => ipcRenderer.invoke('warroom:clear', boardId),
  onWarRoomUpdated: (cb: (state: Record<string, unknown>) => void) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e: Electron.IpcRendererEvent, state: Record<string, unknown>) => cb(state);
    ipcRenderer.on('warroom:updated', handler);
    return () => ipcRenderer.removeListener('warroom:updated', handler);
  },
};

contextBridge.exposeInMainWorld('aura', workshopApi);
