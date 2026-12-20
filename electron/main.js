'use strict'
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron')
const path = require('path')
const fs = require('fs')
const profiles = require('./lib/profiles')
const serverSvc = require('./lib/server')
const ini = require('./lib/ini')
const sandbox = require('./lib/sandbox')
const accounts = require('./lib/accounts')
const mods = require('./lib/mods')
const backup = require('./lib/backup')
const client = require('./lib/client')
const discover = require('./lib/discover')

let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    title: 'PZ 服务器管理器',
    backgroundColor: '#0e1116',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

function getServer(id) {
  const s = profiles.get(id)
  if (!s) throw new Error('服务器不存在')
  return s
}

function ok(fn) {
  return async (event, ...args) => {
    try {
      const data = await fn(...args)
      return { ok: true, data }
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) }
    }
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}

if (gotLock) app.whenReady().then(() => {
  // 首次运行自动导入默认的两个服务器（若 profile 为空）
  const data = profiles.load()
  if (!data.servers.length) {
    const defaultDir = profiles.DEFAULT_SERVER_DIR
    if (fs.existsSync(defaultDir)) {
      profiles.add({
        name: '旧服务器',
        servername: 'servertest',
        cachedir: profiles.DEFAULT_CACHEDIR,
        serverDir: defaultDir,
        ports: { default: 16261, udp: 16262 },
        launch: { mode: 'bat', bat: 'StartServer64.bat', steam: true },
      })
      profiles.add({
        name: '新服务器',
        servername: 'server2',
        cachedir: 'D:\\PZServer2',
        serverDir: defaultDir,
        ports: { default: 16263, udp: 16264 },
        launch: { mode: 'bat', bat: 'StartServer64_D.bat', steam: true },
      })
    }
  }

  ipcMain.handle('profiles:list', ok(async () => profiles.load().servers))
  ipcMain.handle('profiles:add', ok(async (p) => profiles.add(p)))
  ipcMain.handle('profiles:update', ok(async (id, patch) => profiles.update(id, patch)))
  ipcMain.handle('profiles:remove', ok(async (id) => profiles.remove(id)))

  ipcMain.handle('server:status', ok(async (id) => {
    const s = getServer(id)
    return await serverSvc.status(s)
  }))
  ipcMain.handle('server:start', ok(async (id) => serverSvc.start(getServer(id))))
  ipcMain.handle('server:stop', ok(async (id) => serverSvc.stop(getServer(id))))
  ipcMain.handle('server:restart', ok(async (id) => {
    const s = getServer(id)
    await serverSvc.stop(s)
    await new Promise((r) => setTimeout(r, 4000))
    return serverSvc.start(s)
  }))
  ipcMain.handle('server:log', ok(async (id, lines) => serverSvc.readLog(getServer(id), lines || 200)))
  ipcMain.handle('server:getMemory', ok(async (id) => serverSvc.getMemory(getServer(id))))
  ipcMain.handle('server:setMemory', ok(async (id, xmsMB, xmxMB) => {
    const s = getServer(id)
    const res = serverSvc.setMemory(s, xmsMB, xmxMB)
    profiles.update(id, { launch: { javaArgs: [`-Xms${res.xmsMB}m`, `-Xmx${res.xmxMB}m`] } })
    return res
  }))
  ipcMain.handle('server:moveCachedir', async (event, id, newPath) => {
    try {
      const s = getServer(id)
      const res = await serverSvc.moveCachedir(
        s,
        newPath,
        (p) => {
          if (!event.sender.isDestroyed()) event.sender.send('server:moveProgress', p)
        },
        (info) => {
          profiles.update(id, { cachedir: info.newCachedir })
          if (!event.sender.isDestroyed()) event.sender.send('server:moveProgress', { phase: 'copied', percent: 100, cachedir: info.newCachedir, batUpdated: info.batUpdated })
        }
      )
      profiles.update(id, { cachedir: res.newCachedir })
      return { ok: true, data: res }
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) }
    }
  })

  ipcMain.handle('ini:read', ok(async (id) => ini.readIni(getServer(id))))
  ipcMain.handle('ini:write', ok(async (id, changes) => ini.writeIni(getServer(id), changes)))

  ipcMain.handle('sandbox:read', ok(async (id) => sandbox.readSandbox(getServer(id))))
  ipcMain.handle('sandbox:write', ok(async (id, changes) => sandbox.writeSandbox(getServer(id), changes)))

  ipcMain.handle('accounts:list', ok(async (id) => accounts.list(getServer(id))))
  ipcMain.handle('accounts:add', ok(async (id, payload) => accounts.add(getServer(id), payload)))
  ipcMain.handle('accounts:update', ok(async (id, accId, payload) => accounts.update(getServer(id), accId, payload)))
  ipcMain.handle('accounts:remove', ok(async (id, accId) => accounts.removeAccount(getServer(id), accId)))
  ipcMain.handle('accounts:wipe', ok(async (id) => accounts.wipePlayers(getServer(id))))
  ipcMain.handle('accounts:resetDefault', ok(async (id, accId) => accounts.resetToDefault(getServer(id), accId)))
  ipcMain.handle('accounts:resetAllDefault', ok(async (id) => accounts.resetAllToDefault(getServer(id))))

  ipcMain.handle('mods:analyze', ok(async (id) => mods.analyze(getServer(id))))
  ipcMain.handle('mods:removeMissing', ok(async (id) => mods.removeMissing(getServer(id))))

  ipcMain.handle('backup:list', ok(async (id) => backup.list(getServer(id))))
  ipcMain.handle('backup:create', ok(async (id) => backup.create(getServer(id))))
  ipcMain.handle('backup:restore', ok(async (id, name) => backup.restore(getServer(id), name)))

  ipcMain.handle('discover:cachedir', ok(async (dir) => discover.scanCachedir(dir)))
  ipcMain.handle('discover:serverDir', ok(async (dir) => discover.scanServerDir(dir)))
  ipcMain.handle('discover:findInstalls', ok(async () => discover.findServerInstalls()))
  ipcMain.handle('discover:ensureBat', ok(async (serverDir, batName, cachedir, servername) => discover.ensureBatArgs(serverDir, batName, cachedir, servername)))

  ipcMain.handle('client:get', ok(async () => client.get()))
  ipcMain.handle('client:set', ok(async (options) => client.set(options)))

  ipcMain.handle('app:defaults', ok(async () => ({
    serverDir: profiles.DEFAULT_SERVER_DIR,
    cachedir: profiles.DEFAULT_CACHEDIR,
  })))

  ipcMain.handle('dialog:openDirectory', async () => {
    const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (res.canceled) return { canceled: true }
    return { canceled: false, path: res.filePaths[0] }
  })

  ipcMain.handle('shell:openPath', ok(async (p) => {
    const r = await shell.openPath(p)
    if (r) throw new Error(r)
    return true
  }))

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})


app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
