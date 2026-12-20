'use strict'
const { contextBridge, ipcRenderer } = require('electron')

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args)
}

contextBridge.exposeInMainWorld('pz', {
  profiles: {
    list: () => invoke('profiles:list'),
    add: (p) => invoke('profiles:add', p),
    update: (id, patch) => invoke('profiles:update', id, patch),
    remove: (id) => invoke('profiles:remove', id),
  },
  server: {
    status: (id) => invoke('server:status', id),
    start: (id) => invoke('server:start', id),
    stop: (id) => invoke('server:stop', id),
    restart: (id) => invoke('server:restart', id),
    log: (id, lines) => invoke('server:log', id, lines),
    getMemory: (id) => invoke('server:getMemory', id),
    setMemory: (id, xmsMB, xmxMB) => invoke('server:setMemory', id, xmsMB, xmxMB),
    moveCachedir: (id, newPath) => invoke('server:moveCachedir', id, newPath),
    onMoveProgress: (cb) => {
      const listener = (_event, data) => cb(data)
      ipcRenderer.on('server:moveProgress', listener)
      return () => ipcRenderer.removeListener('server:moveProgress', listener)
    },
  },
  ini: {
    read: (id) => invoke('ini:read', id),
    write: (id, changes) => invoke('ini:write', id, changes),
  },
  sandbox: {
    read: (id) => invoke('sandbox:read', id),
    write: (id, changes) => invoke('sandbox:write', id, changes),
  },
  accounts: {
    list: (id) => invoke('accounts:list', id),
    add: (id, payload) => invoke('accounts:add', id, payload),
    update: (id, accId, payload) => invoke('accounts:update', id, accId, payload),
    remove: (id, accId) => invoke('accounts:remove', id, accId),
    wipe: (id) => invoke('accounts:wipe', id),
    resetDefault: (id, accId) => invoke('accounts:resetDefault', id, accId),
    resetAllDefault: (id) => invoke('accounts:resetAllDefault', id),
  },
  mods: {
    analyze: (id) => invoke('mods:analyze', id),
    removeMissing: (id) => invoke('mods:removeMissing', id),
  },
  backup: {
    list: (id) => invoke('backup:list', id),
    create: (id) => invoke('backup:create', id),
    restore: (id, name) => invoke('backup:restore', id, name),
  },
  discover: {
    cachedir: (dir) => invoke('discover:cachedir', dir),
    serverDir: (dir) => invoke('discover:serverDir', dir),
    findInstalls: () => invoke('discover:findInstalls'),
    ensureBat: (serverDir, batName, cachedir, servername) => invoke('discover:ensureBat', serverDir, batName, cachedir, servername),
  },
  client: {
    get: () => invoke('client:get'),
    set: (options) => invoke('client:set', options),
  },
  app: {
    defaults: () => invoke('app:defaults'),
    openDirectoryDialog: () => invoke('dialog:openDirectory'),
    openPath: (p) => invoke('shell:openPath', p),
  },
})
