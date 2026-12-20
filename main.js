'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

let mainWindow = null;

const stateFile = () => path.join(app.getPath('userData'), 'state.json');
const backupsDir = () => path.join(app.getPath('userData'), 'backups');

// ---------- Native dialog strings ----------

let uiLang = 'pt-BR';

const MAIN_STRINGS = {
  'pt-BR': {
    openPlaylistTitle: 'Abrir playlist',
    savePlaylistTitle: 'Salvar playlist M3U',
    openProjectTitle: 'Importar projeto',
    saveProjectTitle: 'Exportar projeto',
    filterPlaylists: 'Playlists M3U',
    filterAll: 'Todos os arquivos',
    filterProject: 'Projeto M3U Studio',
    bigFileTitle: 'Arquivo grande',
    bigFileMessage: 'O arquivo {name} tem {size} MB.',
    bigFileDetail: 'Playlists muito grandes podem deixar o app lento.',
    openAnyway: 'Abrir mesmo assim',
    skipFile: 'Pular arquivo',
    chooseVlcTitle: 'Escolha o vlc.exe',
    filterExe: 'Programa'
  },
  en: {
    openPlaylistTitle: 'Open playlist',
    savePlaylistTitle: 'Save M3U playlist',
    openProjectTitle: 'Import project',
    saveProjectTitle: 'Export project',
    filterPlaylists: 'M3U playlists',
    filterAll: 'All files',
    filterProject: 'M3U Studio project',
    bigFileTitle: 'Large file',
    bigFileMessage: 'The file {name} is {size} MB.',
    bigFileDetail: 'Very large playlists may slow down the app.',
    openAnyway: 'Open anyway',
    skipFile: 'Skip file',
    chooseVlcTitle: 'Choose vlc.exe',
    filterExe: 'Program'
  },
  es: {
    openPlaylistTitle: 'Abrir lista',
    savePlaylistTitle: 'Guardar lista M3U',
    openProjectTitle: 'Importar proyecto',
    saveProjectTitle: 'Exportar proyecto',
    filterPlaylists: 'Listas M3U',
    filterAll: 'Todos los archivos',
    filterProject: 'Proyecto M3U Studio',
    bigFileTitle: 'Archivo grande',
    bigFileMessage: 'El archivo {name} tiene {size} MB.',
    bigFileDetail: 'Las listas muy grandes pueden hacer lenta la app.',
    openAnyway: 'Abrir de todos modos',
    skipFile: 'Omitir archivo',
    chooseVlcTitle: 'Elige vlc.exe',
    filterExe: 'Programa'
  }
};

function L(key, vars) {
  const dict = MAIN_STRINGS[uiLang] || MAIN_STRINGS['pt-BR'];
  let s = dict[key] !== undefined ? dict[key] : MAIN_STRINGS['pt-BR'][key];
  if (vars) {
    s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  }
  return s;
}

ipcMain.handle('app:setLanguage', (_e, lang) => {
  if (MAIN_STRINGS[lang]) uiLang = lang;
  return uiLang;
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0a0d14',
    title: 'M3U Studio',
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#090c13',
      symbolColor: '#9aa7c4',
      height: 40
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------- Playlist files ----------

ipcMain.handle('file:openPlaylist', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: L('openPlaylistTitle'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: L('filterPlaylists'), extensions: ['m3u', 'm3u8'] },
      { name: L('filterAll'), extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePaths.length) return [];

  const out = [];
  for (const p of res.filePaths) {
    const name = path.basename(p);
    try {
      const st = await fsp.stat(p);
      if (st.size > 100 * 1024 * 1024) {
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          buttons: [L('openAnyway'), L('skipFile')],
          defaultId: 1,
          cancelId: 1,
          title: L('bigFileTitle'),
          message: L('bigFileMessage', { name, size: (st.size / 1048576).toFixed(0) }),
          detail: L('bigFileDetail')
        });
        if (response !== 0) continue;
      }
      const content = await fsp.readFile(p, 'utf8');
      out.push({ name, path: p, size: st.size, content });
    } catch (err) {
      out.push({ name, error: String(err && err.message ? err.message : err) });
    }
  }
  return out;
});

ipcMain.handle('file:savePlaylist', async (_e, defaultName, content) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: L('savePlaylistTitle'),
    defaultPath: defaultName || 'playlist.m3u',
    filters: [{ name: L('filterPlaylists'), extensions: ['m3u', 'm3u8'] }]
  });
  if (res.canceled || !res.filePath) return null;
  let target = res.filePath;
  if (!/\.m3u8?$/i.test(target)) target += '.m3u';
  try {
    await fsp.writeFile(target, content, 'utf8');
    return { path: target, name: path.basename(target) };
  } catch (err) {
    return { error: String(err && err.message ? err.message : err) };
  }
});

// ---------- Project files ----------

ipcMain.handle('file:openProject', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: L('openProjectTitle'),
    properties: ['openFile'],
    filters: [
      { name: L('filterProject'), extensions: ['json'] },
      { name: L('filterAll'), extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const content = await fsp.readFile(res.filePaths[0], 'utf8');
    return { name: path.basename(res.filePaths[0]), content };
  } catch (err) {
    return { error: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle('file:saveProject', async (_e, defaultName, content) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: L('saveProjectTitle'),
    defaultPath: defaultName || 'projeto.m3uproj.json',
    filters: [{ name: L('filterProject'), extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return null;
  try {
    await fsp.writeFile(res.filePath, content, 'utf8');
    return { path: res.filePath, name: path.basename(res.filePath) };
  } catch (err) {
    return { error: String(err && err.message ? err.message : err) };
  }
});

// ---------- Saved app state ----------

ipcMain.handle('state:save', async (_e, content) => {
  const file = stateFile();
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, content, 'utf8');
  await fsp.rename(tmp, file);
  return true;
});

// Synchronous save used when the window closes, so the last edits are never lost.
ipcMain.on('state:saveSync', (event, content) => {
  try {
    fs.writeFileSync(stateFile(), content, 'utf8');
    event.returnValue = true;
  } catch {
    event.returnValue = false;
  }
});

ipcMain.handle('state:load', async () => {
  try {
    return await fsp.readFile(stateFile(), 'utf8');
  } catch {
    return null;
  }
});

ipcMain.handle('state:backup', async (_e, content) => {
  const dir = backupsDir();
  await fsp.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(dir, `backup-${stamp}.json`);
  await fsp.writeFile(file, content, 'utf8');
  try {
    const files = (await fsp.readdir(dir)).filter((f) => f.startsWith('backup-')).sort();
    while (files.length > 10) {
      const old = files.shift();
      await fsp.unlink(path.join(dir, old));
    }
  } catch { /* keep the new backup even if cleanup fails */ }
  return file;
});

// ---------- Stream check ----------

async function checkStream(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, code: 0, status: 'Bad URL' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, code: 0, status: 'Bad URL' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Accept: '*/*'
      }
    });
    const code = res.status;
    try {
      if (res.body) await res.body.cancel();
    } catch { /* ignore body cancel errors */ }
    return { ok: code >= 200 && code < 400, code, status: String(code) };
  } catch (err) {
    const timeout = err && err.name === 'AbortError';
    return {
      ok: false,
      code: 0,
      status: timeout ? 'Timeout' : 'Error',
      detail: String((err && err.cause && err.cause.code) || (err && err.message) || '')
    };
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('stream:check', async (_e, url) => checkStream(url));

ipcMain.handle('app:openExternal', async (_e, url) => {
  if (/^https?:\/\//i.test(String(url || ''))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// ---------- VLC ----------

function detectVlc() {
  const candidates = [];
  if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, 'VideoLAN', 'VLC', 'vlc.exe'));
  if (process.env['ProgramFiles(x86)']) candidates.push(path.join(process.env['ProgramFiles(x86)'], 'VideoLAN', 'VLC', 'vlc.exe'));
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'VideoLAN', 'VLC', 'vlc.exe'));
  candidates.push('C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', 'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe');
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch { /* ignore */ }
  }
  return '';
}

ipcMain.handle('vlc:detect', () => detectVlc());

ipcMain.handle('vlc:choose', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: L('chooseVlcTitle'),
    properties: ['openFile'],
    filters: [
      { name: L('filterExe'), extensions: ['exe'] },
      { name: L('filterAll'), extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

ipcMain.handle('vlc:open', async (_e, vlcPath, url) => {
  const exe = String(vlcPath || '').trim();
  const target = String(url || '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
    return { ok: false, error: L('vlcInvalidUrl') };
  }
  try {
    if (!exe || !fs.existsSync(exe)) {
      return { ok: false, error: L('vlcNotFound') };
    }
  } catch {
    return { ok: false, error: L('vlcNotFound') };
  }
  try {
    const child = spawn(exe, [target], { detached: true, stdio: 'ignore' });
    child.on('error', () => { /* handled by the existsSync check above */ });
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});

// ---------- App lifecycle ----------

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
