import { app, BrowserWindow } from 'electron';
import path from 'node:path';

export interface ScreenAnnotationItem {
  kind: 'box' | 'ring' | 'arrow';
  /** Normalized 0..1000 horizontal coordinate (left for box, center for ring/arrow) */
  x: number;
  /** Normalized 0..1000 vertical coordinate (top for box, center for ring/arrow) */
  y: number;
  /** Normalized 0..1000 width (for box) */
  w?: number;
  /** Normalized 0..1000 height (for box) */
  h?: number;
  label?: string;
  color?: string;
}

/**
 * Full-screen click-through transparent Co-Pilot Overlay (Skydive-style on-screen annotations).
 * Draws glowing boxes, target rings, and callout labels directly on top of any Windows app
 * without ever intercepting mouse clicks or stealing keyboard focus!
 */
export class ScreenOverlayManager {
  private win: BrowserWindow | null = null;
  private clearTimer: NodeJS.Timeout | null = null;
  private ready = false;

  private async ensureWindow(bounds: { x: number; y: number; width: number; height: number }): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed()) {
      this.win.setBounds(bounds, false);
      return this.win;
    }

    this.ready = false;
    this.win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      focusable: false,
      hasShadow: false,
      thickFrame: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        contextIsolation: false,
        nodeIntegration: false,
      },
    });

    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setIgnoreMouseEvents(true, { forward: true });

    const htmlPath = path.join(app.getAppPath(), 'renderer', 'overlay.html');
    try {
      await this.win.loadFile(htmlPath);
      this.ready = true;
    } catch (err) {
      if (this.win && !this.win.isDestroyed()) {
        this.win.destroy();
      }
      this.win = null;
      this.ready = false;
      throw err;
    }

    this.win.on('closed', () => {
      this.win = null;
      this.ready = false;
    });

    return this.win;
  }

  async showAnnotations(options: {
    bounds: { x: number; y: number; width: number; height: number };
    annotations: ScreenAnnotationItem[];
    bannerText?: string;
    durationSec?: number;
  }): Promise<void> {
    if (this.clearTimer) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }

    const win = await this.ensureWindow(options.bounds);
    if (!this.ready || win.isDestroyed()) return;

    win.setBounds(options.bounds, false);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true, { forward: true });
    win.showInactive();
    win.moveTop();

    const payloadJson = JSON.stringify(options.annotations);
    const bannerJson = JSON.stringify(options.bannerText || '');
    await win.webContents.executeJavaScript(
      `window.renderAnnotations && window.renderAnnotations(${payloadJson}, ${bannerJson});`,
      true
    );

    const sec = typeof options.durationSec === 'number' ? options.durationSec : 12;
    if (sec > 0) {
      this.clearTimer = setTimeout(() => {
        void this.clear();
      }, Math.max(3, sec) * 1000);
    }
  }

  async clear(): Promise<void> {
    if (this.clearTimer) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
    if (!this.win || this.win.isDestroyed()) return;
    try {
      await this.win.webContents.executeJavaScript(
        `window.clearAnnotations && window.clearAnnotations();`,
        true
      );
      this.win.hide();
    } catch {
      // ignore
    }
  }

  destroy(): void {
    if (this.clearTimer) clearTimeout(this.clearTimer);
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
  }
}
