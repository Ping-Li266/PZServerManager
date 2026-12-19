'use strict'
const fs = require('fs')
const path = require('path')
const { backupFile } = require('./util')

function findVdf() {
  const candidates = []
  // 常见 Steam 路径
  for (const base of ['F:\\Platform\\Steam', 'C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) {
    const u = path.join(base, 'userdata')
    if (fs.existsSync(u)) {
      for (const d of fs.readdirSync(u)) {
        const f = path.join(u, d, 'config', 'localconfig.vdf')
        if (fs.existsSync(f)) candidates.push(f)
      }
    }
  }
  return candidates[0] || null
}

function get(steamAppId = '108600') {
  const file = findVdf()
  if (!file) return { file: null, options: '' }
  const text = fs.readFileSync(file, 'utf8')
  const re = new RegExp(`"${steamAppId}"[\\s\\S]{0,600}?"LaunchOptions"\\s+"((?:[^"\\\\]|\\\\.)*)"`)
  const m = re.exec(text)
  return { file, options: m ? m[1].replace(/\\\\/g, '\\') : '' }
}

function set(newOptions, steamAppId = '108600') {
  const file = findVdf()
  if (!file) throw new Error('找不到 Steam 的 localconfig.vdf')
  backupFile(file)
  let text = fs.readFileSync(file, 'utf8')
  const re = new RegExp(`("${steamAppId}"[\\s\\S]{0,600}?"LaunchOptions"\\s+")((?:[^"\\\\]|\\\\.)*)(")`)
  if (!re.test(text)) throw new Error('找不到 Project Zomboid 的 LaunchOptions，请先在 Steam 里手动设置一次')
  const escaped = String(newOptions).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  text = text.replace(re, (all, a, b, c) => a + escaped + c)
  fs.writeFileSync(file, text, 'utf8')
  return { ok: true, file, options: newOptions }
}

module.exports = { findVdf, get, set }
