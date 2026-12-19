'use strict'
const fs = require('fs')
const path = require('path')
const { ts, runPowerShell, escapePs } = require('./util')

function backupDir(server) {
  return path.join(server.cachedir, 'backups', 'manager')
}

function list(server) {
  const dir = backupDir(server)
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.zip'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f))
      return { name: f, size: st.size, time: st.mtime.toISOString() }
    })
    .sort((a, b) => (a.name < b.name ? 1 : -1))
}

async function create(server) {
  const dir = backupDir(server)
  fs.mkdirSync(dir, { recursive: true })
  const name = `backup-${server.servername}-${ts()}.zip`
  const out = path.join(dir, name)
  const items = []
  const serverIniDir = path.join(server.cachedir, 'Server')
  const dbDir = path.join(server.cachedir, 'db')
  const saveDir = path.join(server.cachedir, 'Saves', 'Multiplayer', server.servername)
  for (const p of [serverIniDir, dbDir, saveDir]) {
    if (fs.existsSync(p)) items.push(p)
  }
  if (!items.length) throw new Error('没有可备份的内容')
  const listExpr = items.map((p) => `'${escapePs(p)}'`).join(',')
  const script = `Compress-Archive -Path ${listExpr} -DestinationPath '${escapePs(out)}' -Force`
  const r = await runPowerShell(script)
  if (!r.ok) throw new Error('备份失败: ' + (r.err || r.out))
  const st = fs.statSync(out)
  return { name, size: st.size, path: out }
}

async function restore(server, name) {
  const dir = backupDir(server)
  const zip = path.join(dir, path.basename(name))
  if (!fs.existsSync(zip)) throw new Error('备份不存在: ' + name)
  const dest = server.cachedir
  const script = `Expand-Archive -Path '${escapePs(zip)}' -DestinationPath '${escapePs(dest)}' -Force`
  const r = await runPowerShell(script)
  if (!r.ok) throw new Error('恢复失败: ' + (r.err || r.out))
  return { ok: true }
}

module.exports = { backupDir, list, create, restore }
