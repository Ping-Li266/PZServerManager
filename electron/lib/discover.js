'use strict'
const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

const DEFAULT_CACHEDIR = path.join(process.env.USERPROFILE || 'C:\\Users\\', 'Zomboid')

function readIniValue(text, key) {
  const m = new RegExp('^\\s*' + key + '\\s*=\\s*(.*)$', 'm').exec(text || '')
  return m ? m[1].trim() : null
}

/** 扫描一个或多个 cachedir，返回其中发现的所有服务器实例 */
function scanCachedir(inputDir) {
  const candidates = []
  if (!inputDir) return { cachedir: '', candidates }
  let dir = path.resolve(String(inputDir))
  if (!fs.existsSync(dir)) return { cachedir: dir, candidates }

  // 情况：用户选的是 Saves/Multiplayer/<name> 之类的存档子目录，向上找 cachedir
  const originalName = path.basename(dir)
  let up = dir
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(up, 'Server', originalName + '.ini'))) {
      dir = up
      break
    }
    const parent = path.dirname(up)
    if (parent === up) break
    up = parent
  }

  const roots = []
  if (fs.existsSync(path.join(dir, 'Server'))) roots.push(dir)
  else {
    // 用户可能选了包含多个服务器文件夹的父目录
    let children = []
    try {
      children = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch (e) {}
    for (const c of children) {
      const sub = path.join(dir, c.name)
      if (fs.existsSync(path.join(sub, 'Server'))) roots.push(sub)
    }
  }

  for (const root of roots) {
    const serverDir = path.join(root, 'Server')
    let files = []
    try {
      files = fs.readdirSync(serverDir).filter((f) => f.toLowerCase().endsWith('.ini'))
    } catch (e) {
      continue
    }
    for (const f of files) {
      const name = f.slice(0, -4)
      const iniPath = path.join(serverDir, f)
      let text = ''
      try {
        text = fs.readFileSync(iniPath, 'utf8')
      } catch (e) {}
      if (!/^\s*Mods\s*=/m.test(text) && !/^\s*DefaultPort\s*=/m.test(text) && !/^\s*Public\s*=/m.test(text)) {
        // 不是服务器主配置（可能是别的 ini）
        continue
      }
      const defaultPort = parseInt(readIniValue(text, 'DefaultPort'), 10) || null
      const udpPort = parseInt(readIniValue(text, 'UDPPort'), 10) || (defaultPort ? defaultPort + 1 : null)
      candidates.push({
        servername: name,
        cachedir: root,
        iniPath,
        defaultPort,
        udpPort,
        publicName: readIniValue(text, 'PublicName') || '',
        hasDb: fs.existsSync(path.join(root, 'db', name + '.db')),
        hasSave: fs.existsSync(path.join(root, 'Saves', 'Multiplayer', name)),
        sizeHint: describeSize(path.join(root, 'Saves', 'Multiplayer', name)),
      })
    }
  }
  return { cachedir: roots[0] || dir, candidates }
}

function describeSize(p) {
  try {
    if (!fs.existsSync(p)) return ''
    let total = 0
    let n = 0
    const walk = (d, depth) => {
      if (depth > 2 || n > 20000) return
      let ents = []
      try {
        ents = fs.readdirSync(d, { withFileTypes: true })
      } catch (e) {
        return
      }
      for (const e of ents) {
        const full = path.join(d, e.name)
        if (e.isDirectory()) walk(full, depth + 1)
        else {
          try {
            total += fs.statSync(full).size
            n++
          } catch (err) {}
        }
      }
    }
    walk(p, 0)
    if (total < 1024 * 1024) return (total / 1024).toFixed(1) + ' KB'
    if (total < 1024 * 1024 * 1024) return (total / 1024 / 1024).toFixed(1) + ' MB'
    return (total / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  } catch (e) {
    return ''
  }
}

/** 扫描服务器安装目录下的启动脚本，解析每个 bat 的参数 */
function scanServerDir(serverDir) {
  const out = { serverDir: '', valid: false, bats: [] }
  if (!serverDir) return out
  const dir = path.resolve(String(serverDir))
  out.serverDir = dir
  if (!fs.existsSync(dir)) return out
  const hasJar = fs.existsSync(path.join(dir, 'java', 'projectzomboid.jar'))
  const hasJre = fs.existsSync(path.join(dir, 'jre64', 'bin', 'java.exe'))
  out.valid = hasJar || hasJre
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.bat'))
  } catch (e) {}
  for (const f of files) {
    let text = ''
    try {
      text = fs.readFileSync(path.join(dir, f), 'utf8')
    } catch (e) {
      continue
    }
    if (!/GameServer/i.test(text)) continue
    const mServer = /-servername\s+("?[^"\s]+"?)/.exec(text)
    const mCache = /-cachedir=(?:"([^"]+)"|(\S+))/.exec(text)
    let servername = mServer ? mServer[1].replace(/"/g, '') : null
    let cachedir = mCache ? (mCache[1] || mCache[2]) : null
    if (!servername) servername = 'servertest'
    if (!cachedir) cachedir = DEFAULT_CACHEDIR
    const mXms = /-Xms(\d+)([mg])?/i.exec(text)
    const mXmx = /-Xmx(\d+)([mg])?/i.exec(text)
    out.bats.push({
      file: f,
      path: path.join(dir, f),
      servername,
      cachedir,
      hasExplicitServername: !!mServer,
      hasExplicitCachedir: !!mCache,
      xmsMB: mXms ? (mXms[2] && mXms[2].toLowerCase() === 'g' ? parseInt(mXms[1], 10) * 1024 : parseInt(mXms[1], 10)) : null,
      xmxMB: mXmx ? (mXmx[2] && mXmx[2].toLowerCase() === 'g' ? parseInt(mXmx[1], 10) * 1024 : parseInt(mXmx[1], 10)) : null,
    })
  }
  return out
}

/** 从常见路径和 Steam 注册表查找专用服务器安装目录 */
async function findServerInstalls() {
  const found = new Set()
  const addIfValid = (dir) => {
    if (!dir) return
    if (fs.existsSync(path.join(dir, 'java', 'projectzomboid.jar')) || fs.existsSync(path.join(dir, 'jre64', 'bin', 'java.exe'))) {
      found.add(path.resolve(dir))
    }
  }
  // 固定常见位置
  addIfValid('C:\\Program Files (x86)\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server')
  addIfValid('C:\\Program Files\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server')
  addIfValid('F:\\Platform\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server')
  addIfValid(DEFAULT_CACHEDIR)

  // 枚举盘符下的常见 Steam 目录
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    for (const rel of [
      'Steam\\steamapps\\common\\Project Zomboid Dedicated Server',
      'Platform\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server',
      'Program Files (x86)\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server',
      'SteamLibrary\\steamapps\\common\\Project Zomboid Dedicated Server',
      'steamapps\\common\\Project Zomboid Dedicated Server',
    ]) {
      addIfValid(`${drive}:\\${rel}`)
    }
  }

  // 读取 Steam 安装位置
  for (const key of [
    'HKCU:\\Software\\Valve\\Steam',
    'HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam',
    'HKLM:\\SOFTWARE\\Valve\\Steam',
  ]) {
    try {
      const val = await new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-Command', `(Get-ItemProperty '${key}' -ErrorAction SilentlyContinue).SteamPath -or (Get-ItemProperty '${key}' -ErrorAction SilentlyContinue).InstallPath`],
          { windowsHide: true },
          (err, stdout) => resolve(err ? '' : String(stdout || '').trim())
        )
      })
      if (val) {
        addIfValid(path.join(val, 'steamapps', 'common', 'Project Zomboid Dedicated Server'))
        // 解析 libraryfolders.vdf
        const vdf = path.join(val, 'steamapps', 'libraryfolders.vdf')
        if (fs.existsSync(vdf)) {
          try {
            const text = fs.readFileSync(vdf, 'utf8')
            for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) {
              addIfValid(path.join(m[1], 'steamapps', 'common', 'Project Zomboid Dedicated Server'))
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
  }
  return Array.from(found)
}

/**
 * 确保启动脚本包含正确的 -cachedir 和 -servername（仅在缺少且与默认值不同时补上）
 */
function ensureBatArgs(serverDir, batName, cachedir, servername) {
  if (!serverDir || !batName) return { ok: false, changed: false }
  const bat = path.isAbsolute(batName) ? batName : path.join(serverDir, batName)
  if (!fs.existsSync(bat)) throw new Error('找不到启动脚本: ' + bat)
  const original = fs.readFileSync(bat, 'utf8')
  let next = original
  const defCache = path.resolve(DEFAULT_CACHEDIR)
  const wantCache = path.resolve(cachedir || DEFAULT_CACHEDIR)
  const quotedCache = /\s/.test(wantCache) ? `"${wantCache}"` : wantCache

  if (!/-cachedir=/.test(next) && wantCache.toLowerCase() !== defCache.toLowerCase()) {
    next = next.replace(/(zombie\.network\.GameServer\b)/, `$1 -cachedir=${quotedCache}`)
  }
  if (!/-servername\s/.test(next) && servername && servername !== 'servertest') {
    next = next.replace(/(zombie\.network\.GameServer\b)/, `$1 -servername ${servername}`)
  }
  const changed = next !== original
  if (changed) {
    fs.copyFileSync(bat, `${bat}.bak-${Date.now()}`)
    fs.writeFileSync(bat, next, 'utf8')
  }
  return { ok: true, changed, bat }
}

module.exports = { scanCachedir, scanServerDir, findServerInstalls, ensureBatArgs, DEFAULT_CACHEDIR }
