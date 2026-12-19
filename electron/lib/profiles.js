'use strict'
const fs = require('fs')
const path = require('path')
const { app } = require('electron')
const crypto = require('crypto')

const DEFAULT_SERVER_DIR =
  'F:\\Platform\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server'
const DEFAULT_CACHEDIR = path.join(process.env.USERPROFILE || 'C:\\Users\\', 'Zomboid')

function profilesFile() {
  return path.join(app.getPath('userData'), 'profiles.json')
}

function load() {
  const file = profilesFile()
  try {
    if (!fs.existsSync(file)) return { servers: [] }
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!data || !Array.isArray(data.servers)) return { servers: [] }
    return data
  } catch (e) {
    return { servers: [] }
  }
}

function save(data) {
  const file = profilesFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

function normalizePortPair(port) {
  const p = parseInt(port, 10) || 16261
  return { default: p, udp: p + 1 }
}

function add(profile) {
  const data = load()
  const id = profile.id || crypto.randomUUID()
  const serverDir = profile.serverDir || DEFAULT_SERVER_DIR
  const cachedir = profile.cachedir || DEFAULT_CACHEDIR
  const servername = profile.servername || 'servertest'
  const entry = {
    id,
    name: profile.name || servername,
    servername,
    cachedir,
    serverDir,
    ports: profile.ports || normalizePortPair(profile.port || defaultPortFor(servername)),
    launch: {
      mode: profile.launch?.mode || 'bat',
      bat: profile.launch?.bat || batFor(servername),
      steam: profile.launch?.steam !== false,
      javaArgs: profile.launch?.javaArgs || ['-Xms4g', '-Xmx4g'],
    },
    autoBackup: profile.autoBackup || { enabled: false, keep: 10 },
  }
  data.servers.push(entry)
  save(data)
  return entry
}

function defaultPortFor(servername) {
  return servername === 'servertest' ? 16261 : 16263
}

function batFor(servername) {
  return servername === 'servertest' ? 'StartServer64.bat' : `StartServer64_${servername}.bat`
}

function update(id, patch) {
  const data = load()
  const idx = data.servers.findIndex((s) => s.id === id)
  if (idx < 0) throw new Error('服务器不存在')
  const cur = data.servers[idx]
  const next = {
    ...cur,
    ...patch,
    id: cur.id,
    ports: patch.ports || cur.ports,
    launch: { ...cur.launch, ...(patch.launch || {}) },
    autoBackup: { ...cur.autoBackup, ...(patch.autoBackup || {}) },
  }
  data.servers[idx] = next
  save(data)
  return next
}

function remove(id) {
  const data = load()
  const idx = data.servers.findIndex((s) => s.id === id)
  if (idx < 0) throw new Error('服务器不存在')
  const [removed] = data.servers.splice(idx, 1)
  save(data)
  return removed
}

function get(id) {
  return load().servers.find((s) => s.id === id) || null
}

function findPortsInUse() {
  return []
}

module.exports = {
  DEFAULT_SERVER_DIR,
  DEFAULT_CACHEDIR,
  profilesFile,
  load,
  save,
  add,
  update,
  remove,
  get,
  defaultPortFor,
  batFor,
}
