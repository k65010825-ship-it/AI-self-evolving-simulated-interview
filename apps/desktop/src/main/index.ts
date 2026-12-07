import { writeFileSync } from 'node:fs';
import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CredentialVault, createElectronVaultCipher } from './credential-vault.ts';
import { ManagementClient } from './management-client.ts';
import { RpgMetaStore } from './rpg-meta-store.ts';
import { SidecarManager } from './sidecar-manager.ts';
import { createDesktopHandlers, registerDesktopIpc } from './ipc.ts';

const here = dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | undefined;
let quitDrained = false;
let unsubscribeSidecarEvents: (() => void) | undefined;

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
    const allowedOrigin = requestingUrl.startsWith('file://');
    callback(permission === 'media' && allowedOrigin);
  });
  mainWindow.webContents.session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return permission === 'media' && requestingOrigin === 'file://';
  });

  if (process.env.INTERVIEW_SMOKE_TEST === '1') {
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
        const summary = {
          ok: status.ok && roles.ok && heroImageLoaded,
          profileSchemaVersion: status.ok ? status.data.profileSchemaVersion : null,
          sidecarMode: status.ok ? status.data.sidecarMode : null,
          capabilities: status.ok ? status.data.capabilities : [],
          rolesCount: roles.ok ? roles.data.length : 0,
          heroImageLoaded,
          heroNaturalWidth: heroProbe.naturalWidth,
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
  void mainWindow.loadFile(join(here, 'renderer', 'index.html'));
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

void app.whenReady().then(() => {
  if (!singleInstance) return;
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
