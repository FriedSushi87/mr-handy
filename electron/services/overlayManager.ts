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
 * - Uses monotonic generation counter so concurrent `showAnnotations()` / `clear()` calls never race
 * - Uses `setIgnoreMouseEvents(true)` WITHOUT `{ forward: true }` (no system-wide WH_MOUSE_LL hook!)
 * - Applies bounds twice on multi-DPI transitions so Windows scales the frameless overlay cleanly
 */
export class ScreenOverlayManager {
  private win: BrowserWindow | null = null;
  private readyPromise: Promise<BrowserWindow> | null = null;
  private clearTimer: NodeJS.Timeout | null = null;
  private generation = 0;

  private ensureWindow(bounds: { x: number; y: number; width: number; height: number }): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed() && this.readyPromise) {
      return this.readyPromise;
    }

    const win = new BrowserWindow({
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
        sandbox: true,
      },
    });

    this.win = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);

    const htmlPath = path.join(app.getAppPath(), 'renderer', 'overlay.html');
    this.readyPromise = win
      .loadFile(htmlPath)
      .then(() => win)
      .catch((err) => {
        if (this.win === win) {
          this.win = null;
          this.readyPromise = null;
        }
        if (!win.isDestroyed()) win.destroy();
        throw err;
      });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.readyPromise = null;
      }
    });

    return this.readyPromise;
  }

  async showAnnotations(options: {
    bounds: { x: number; y: number; width: number; height: number };
    annotations: ScreenAnnotationItem[];
    bannerText?: string;
    durationSec?: number;
  }): Promise<void> {
    const myGen = ++this.generation;
    if (this.clearTimer) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }

    const win = await this.ensureWindow(options.bounds);
    if (myGen !== this.generation || win.isDestroyed()) return;

    // Two-pass setBounds ensures Windows properly recalculates frameless window size across mixed-DPI monitors
    win.setBounds(options.bounds, false);
    win.setBounds(options.bounds, false);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    win.showInactive();
    win.moveTop();

    const payloadJson = JSON.stringify(options.annotations);
    const bannerJson = JSON.stringify(options.bannerText || '');
    await win.webContents.executeJavaScript(
      `window.renderAnnotations && window.renderAnnotations(${payloadJson}, ${bannerJson});`,
      true
    );

    if (myGen !== this.generation || win.isDestroyed()) return;

    const sec = typeof options.durationSec === 'number' ? options.durationSec : 12;
    if (sec > 0) {
      this.clearTimer = setTimeout(() => {
        if (myGen === this.generation) {
          void this.clear();
        }
      }, Math.max(3, sec) * 1000);
    }
  }

  async clear(): Promise<void> {
    this.generation++;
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
    this.generation++;
    if (this.clearTimer) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
    this.readyPromise = null;
  }
}
