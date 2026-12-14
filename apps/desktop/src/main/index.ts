import { existsSync, statSync, writeFileSync } from 'node:fs';
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage } from 'electron';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CredentialVault, createElectronVaultCipher } from './credential-vault.ts';
import { ManagementClient } from './management-client.ts';
import { RpgMetaStore } from './rpg-meta-store.ts';
import { SidecarManager } from './sidecar-manager.ts';
import { createDesktopHandlers, registerDesktopIpc } from './ipc.ts';

const here = dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | undefined;
let quitDrained = false;
let unsubscribeSidecarEvents: (() => void) | undefined;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'abyss',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

if (process.env.INTERVIEW_USER_DATA_DIR) {
  app.setPath('userData', process.env.INTERVIEW_USER_DATA_DIR);
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function assertTrusted(rawEvent: unknown): void {
  const event = rawEvent as Electron.IpcMainInvokeEvent;
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('IPC sender is not the application main frame.');
  }
}

const vault = new CredentialVault(join(app.getPath('userData'), 'vault'), createElectronVaultCipher(safeStorage));
const rpgMeta = new RpgMetaStore(app.getPath('userData'));
const sidecar = new SidecarManager({
  userDataDir: app.getPath('userData'),
  resourcesPath: process.resourcesPath,
  resolveCredential: (request) => vault.resolveCredential(request),
});
const api = new ManagementClient(process.env.INTERVIEW_API_URL ?? 'http://127.0.0.1:3100');

const handlers = createDesktopHandlers({
  getVersion: () => app.getVersion(),
  sidecar,
  vault,
  api,
  rpgMeta,
  pickDirectory: async () => {
    const dialogOpts = {
      title: '选择本地离线内容包目录',
      properties: ['openDirectory'] as ('openDirectory')[],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0] ?? null;
  },
});

unsubscribeSidecarEvents = registerDesktopIpc(ipcMain, assertTrusted, handlers, sidecar, (event) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('interview:job-event', event);
  }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#06142d',
    show: process.env.INTERVIEW_SMOKE_TEST !== '1',
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const requestingUrl = details.requestingUrl ?? '';
    const allowedOrigin = requestingUrl.startsWith('abyss://app/') || requestingUrl.startsWith('file://');
    callback(permission === 'media' && allowedOrigin);
  });
  mainWindow.webContents.session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return permission === 'media' && (requestingOrigin === 'abyss://app' || requestingOrigin === 'file://');
  });

  if (process.env.INTERVIEW_SMOKE_TEST === '1') {
    const consoleErrors: string[] = [];
    mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      if (level >= 3) {
        consoleErrors.push(`${sourceId}:${line} ${message}`);
      }
    });

    mainWindow.webContents.once('did-finish-load', () => {
      void (async () => {
        const status = await handlers.getRuntimeStatus();
        const roles = await handlers.listRoles();
        const heroProbe = (await mainWindow?.webContents
          .executeJavaScript(
            `new Promise((resolve) => {
              requestAnimationFrame(() => {
                setTimeout(() => {
                  const img = document.querySelector('#home .hero img');
                  if (!img) return resolve({ found: false, complete: false, naturalWidth: 0, naturalHeight: 0 });
                  if (img.complete) return resolve({ found: true, complete: true, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
                  img.addEventListener('load', () => resolve({ found: true, complete: true, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }), { once: true });
                  img.addEventListener('error', () => resolve({ found: true, complete: true, naturalWidth: 0, naturalHeight: 0 }), { once: true });
                }, 220);
              });
            })`,
          )
          .catch(() => ({ found: false, complete: false, naturalWidth: 0, naturalHeight: 0 }))) as {
          found: boolean;
          complete: boolean;
          naturalWidth: number;
          naturalHeight: number;
        };
        const heroImageLoaded = Boolean(heroProbe.found && heroProbe.complete && heroProbe.naturalWidth > 0);
        const homeLayoutProbe = (await mainWindow?.webContents
          .executeJavaScript(
            `(() => {
              const title = document.querySelector('#home .screen-title')?.getBoundingClientRect();
              const desc = document.querySelector('#home .main-desc')?.getBoundingClientRect();
              const menu = document.querySelector('#mainMenu')?.getBoundingClientRect();
              const note = document.querySelector('#home .menu-note')?.getBoundingClientRect();
              const items = document.querySelectorAll('#mainMenu button.menu-item').length;
              const extras = document.querySelectorAll('#mainMenu button.menu-extra').length;
              const noOverlap = Boolean(
                title && desc && menu && note &&
                title.bottom < desc.top &&
                desc.bottom < menu.top &&
                menu.bottom < note.top
              );
              return { items, extras, noOverlap };
            })()`,
          )
          .catch(() => ({ items: 0, extras: -1, noOverlap: false }))) as {
          items: number;
          extras: number;
          noOverlap: boolean;
        };
        const assetProbe = (await mainWindow?.webContents
          .executeJavaScript(
            `Promise.all([
              fetch('./abyss-pages/02_report.html').then((r) => r.ok),
              fetch('./abyss-pages/06_training.html').then((r) => r.ok),
              fetch('./abyss-pages/assets/abyss-neon-contour-loop.mp4', { headers: { Range: 'bytes=0-15' } }).then((r) => r.ok || r.status === 206),
            ]).then((xs) => xs.every(Boolean)).catch(() => false)`,
          )
          .catch(() => false)) as boolean;

        const visualIframeChecks = (await mainWindow?.webContents
          .executeJavaScript(
            `(async () => {
              const specs = [
                ['面试战报', '02_report.html', 'renderAbyssReport'],
                ['历史档案', '03_history.html', 'renderAbyssHistory'],
                ['成长档案', '04_growth.html', 'renderAbyssGrowth'],
                ['进化实验室', '05_lab.html', 'renderAbyssLab'],
                ['修炼任务', '06_training.html', 'renderAbyssTasks'],
                ['竞技大厅', '07_arena.html', 'renderAbyssArena'],
                ['奖励中心', '08_rewards.html', 'renderAbyssRewards'],
              ];
              const buttons = Array.from(document.querySelectorAll('#abyss-topbar .topbar-routes button'));
              const passedPages = [];
              const failedPages = [];
              const waitFor = (fn, ms = 5000) => new Promise((resolve) => {
                const start = Date.now();
                const tick = () => {
                  try {
                    if (fn()) return resolve(true);
                  } catch {}
                  if (Date.now() - start >= ms) return resolve(false);
                  setTimeout(tick, 40);
                };
                tick();
              });
              for (const [label, htmlFile, fnName] of specs) {
                const btn = buttons.find((b) => b.textContent?.trim() === label);
                if (!btn) {
                  failedPages.push(htmlFile + ':missing_button');
                  continue;
                }
                btn.click();
                const ready = await waitFor(() => {
                  const frame = document.querySelector('iframe.abyss-visual-frame');
                  if (!frame || !frame.getAttribute('src')?.endsWith(htmlFile)) return false;
                  const win = frame.contentWindow;
                  if (!win || !win.document || win.document.readyState !== 'complete') return false;
                  if (typeof win[fnName] !== 'function') return false;
                  if (htmlFile === '06_training.html') {
                    const srcEl = win.document.querySelector('#bgVideo source');
                    if (!srcEl || !srcEl.getAttribute('src')?.endsWith('abyss-neon-contour-loop.mp4')) return false;
                  }
                  return true;
                }, 5000);
                if (ready) passedPages.push(htmlFile);
                else failedPages.push(htmlFile + ':iframe_not_ready');
              }
              const homeBtn = buttons.find((b) => b.textContent?.trim() === '指挥中心');
              if (homeBtn) homeBtn.click();
              return { checkedPages: specs.length, passedPages, failedPages };
            })()`,
          )
          .catch(() => ({
            checkedPages: 7,
            passedPages: [] as string[],
            failedPages: ['smoke_eval_failed'],
          }))) as { checkedPages: number; passedPages: string[]; failedPages: string[] };

        const summary = {
          ok:
            status.ok &&
            roles.ok &&
            heroImageLoaded &&
            homeLayoutProbe.items === 10 &&
            homeLayoutProbe.extras === 0 &&
            homeLayoutProbe.noOverlap &&
            assetProbe &&
            visualIframeChecks.failedPages.length === 0 &&
            consoleErrors.length === 0,
          profileSchemaVersion: status.ok ? status.data.profileSchemaVersion : null,
          sidecarMode: status.ok ? status.data.sidecarMode : null,
          capabilities: status.ok ? status.data.capabilities : [],
          rolesCount: roles.ok ? roles.data.length : 0,
          heroImageLoaded,
          heroNaturalWidth: heroProbe.naturalWidth,
          homeLayoutProbe,
          visualPagesLoaded: assetProbe,
          visualIframeChecks,
          consoleErrors,
        };
        const outPath = process.env.INTERVIEW_SMOKE_OUT;
        if (outPath) {
          writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
        }
        console.log('SMOKE_OK ' + JSON.stringify(summary));
        app.quit();
      })();
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = undefined;
  });
  void mainWindow.loadURL('abyss://app/index.html');
}

app.on('before-quit', (event) => {
  if (quitDrained) return;
  event.preventDefault();
  quitDrained = true;
  unsubscribeSidecarEvents?.();
  unsubscribeSidecarEvents = undefined;
  void sidecar.close().finally(() => {
    app.quit();
  });
});

function registerAbyssProtocol() {
  const rendererRoot = resolve(here, 'renderer');
  protocol.handle('abyss', async (request) => {
    const parsed = new URL(request.url);
    if (parsed.hostname !== 'app') {
      return new Response('Forbidden', { status: 403 });
    }
    const rawPath = parsed.pathname === '/' || parsed.pathname === '' ? '/index.html' : parsed.pathname;
    let decodedRel: string;
    try {
      decodedRel = decodeURIComponent(rawPath).replace(/^\/+/, '');
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
    const target = resolve(rendererRoot, decodedRel || 'index.html');
    if (target !== rendererRoot && !target.startsWith(rendererRoot + sep)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!existsSync(target) || !statSync(target).isFile()) {
      return new Response('Not Found', { status: 404 });
    }
    const headers = new Headers();
    const range = request.headers.get('range');
    if (range) headers.set('range', range);
    return net.fetch(pathToFileURL(target).toString(), { headers });
  });
}

void app.whenReady().then(() => {
  if (!singleInstance) return;
  registerAbyssProtocol();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
