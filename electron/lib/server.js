'use strict'
const fs = require('fs')
const path = require('path')
const { spawn, execFile } = require('child_process')
const { Worker } = require('worker_threads')
const { listJavaProcesses, readText, backupFile, runPowerShell } = require('./util')

function cachedirOf(server) {
  return server.cachedir || path.join(process.env.USERPROFILE || '', 'Zomboid')
}

function logPath(server) {
  return path.join(cachedirOf(server), 'server-console.txt')
}

function normCmd(cmd) {
  return String(cmd || '').replace(/"/g, '')
}

/** 判断某个 java 进程命令是否属于该服务器 */
function processMatches(server, cmd) {
  const c = normCmd(cmd)
  if (!/GameServer/.test(c)) return false
  // servername
  const mServer = /-servername\s+(\S+)/.exec(c)
  const procServer = mServer ? mServer[1] : 'servertest'
  if (procServer !== server.servername) return false
  // cachedir
  const mCache = /-cachedir=([^\s]+)/.exec(c)
  const procCache = mCache ? mCache[1] : path.join(process.env.USERPROFILE || '', 'Zomboid')
  const want = cachedirOf(server)
  return path.resolve(procCache).toLowerCase() === path.resolve(want).toLowerCase()
}

async function findProcesses(server) {
  const procs = await listJavaProcesses()
  return procs.filter((p) => processMatches(server, p.cmd))
}

async function isPortListening(port) {
  const script = `(Get-NetUDPEndpoint -LocalPort ${Number(port)} -ErrorAction SilentlyContinue | Measure-Object).Count`
  const r = await runPowerShell(script)
  return r.ok && parseInt((r.out || '0').trim(), 10) > 0
}

async function status(server) {
  const procs = await findProcesses(server)
  const running = procs.length > 0
  const portOpen = server.ports?.default ? await isPortListening(server.ports.default) : false
  let logSize = 0
  let logTime = null
  try {
    const st = fs.statSync(logPath(server))
    logSize = st.size
    logTime = st.mtime.toISOString()
  } catch (e) {}
  return { running, pids: procs.map((p) => p.pid), portOpen, logSize, logTime, logPath: logPath(server) }
}

function batPathOf(server) {
  const dir = server.serverDir
  const bat = server.launch?.bat || 'StartServer64.bat'
  return path.isAbsolute(bat) ? bat : path.join(dir, bat)
}

async function start(server) {
  const st = await status(server)
  if (st.running) throw new Error('服务器已经在运行 (PID ' + st.pids.join(', ') + ')')
  const bat = batPathOf(server)
  if (!fs.existsSync(bat)) throw new Error('找不到启动脚本: ' + bat)
  // 用 cmd 启动 bat（窗口隐藏，后台运行）
  const child = spawn('cmd.exe', ['/c', bat], {
    cwd: server.serverDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
  return { ok: true, pid: child.pid, bat }
}

async function stop(server) {
  const procs = await findProcesses(server)
  if (!procs.length) return { ok: true, stopped: 0 }
  for (const p of procs) {
    await runPowerShell(`Stop-Process -Id ${p.pid} -Force -ErrorAction SilentlyContinue`)
  }
  // 结束对应的 cmd 启动窗口（bat 里的 PAUSE 残留）
  const batName = path.basename(batPathOf(server))
  await runPowerShell(
    `Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -match '${batName.replace(/'/g, "''")}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
  )
  return { ok: true, stopped: procs.length }
}

async function readLog(server, lines = 200) {
  const file = logPath(server)
  if (!fs.existsSync(file)) return { file, exists: false, text: '' }
  let buf = fs.readFileSync(file)
  const max = 512 * 1024
  if (buf.length > max) buf = buf.subarray(buf.length - max)
  const arr = buf.toString('utf8').split(/\r?\n/)
  return { file, exists: true, text: arr.slice(-lines).join('\n'), size: fs.statSync(file).size }
}

const SHARED_DEFAULT_CACHEDIR = path.join(process.env.USERPROFILE || '', 'Zomboid')

function isSharedCachedir(server) {
  return path.resolve(server.cachedir).toLowerCase() === path.resolve(SHARED_DEFAULT_CACHEDIR).toLowerCase()
}

/**
 * 生成移动计划：
 *  - 普通独立 cachedir：移动全部顶层内容
 *  - 共享的默认用户目录（C:\Users\xxx\Zomboid，与客户端共用）：
 *      只移动服务器相关数据（Server/db/Logs/backups/Saves/Multiplayer/<servername> 等），
 *      客户端自己的配置、viewpoint 缓存、单机存档等保持原位；
 *      options.ini / version.txt 只复制不删除，客户端仍可正常使用。
 */
function buildMovePlan(server) {
  const oldDir = path.resolve(server.cachedir)
  if (!isSharedCachedir(server)) {
    const ents = fs.readdirSync(oldDir)
    return ents.map((name) => ({ rel: name, copyOnly: false }))
  }
  const plan = []
  for (const name of ['Server', 'db', 'Logs', 'backups', 'mod_storage', 'Lua', 'Crafting', 'messaging']) {
    if (fs.existsSync(path.join(oldDir, name))) plan.push({ rel: name, copyOnly: false })
  }
  const saveRel = path.join('Saves', 'Multiplayer', server.servername)
  if (fs.existsSync(path.join(oldDir, saveRel))) plan.push({ rel: saveRel, copyOnly: false })
  for (const name of ['latestSave.ini', 'ItemTracker.log', 'server-console.txt']) {
    if (fs.existsSync(path.join(oldDir, name))) plan.push({ rel: name, copyOnly: false })
  }
  for (const name of ['options.ini', 'version.txt']) {
    if (fs.existsSync(path.join(oldDir, name))) plan.push({ rel: name, copyOnly: true })
  }
  return plan
}

async function moveCachedir(server, newPathRaw, onProgress, onCopied) {
  const st = await status(server)
  if (st.running) throw new Error('请先停止服务器再移动存档目录')
  const oldDir = path.resolve(server.cachedir)
  const newDir = path.resolve(String(newPathRaw || '').trim())
  if (!newPathRaw || !String(newPathRaw).trim()) throw new Error('请填写新的存档目录')
  if (oldDir.toLowerCase() === newDir.toLowerCase()) throw new Error('新旧目录相同')
  const rel = path.relative(oldDir, newDir)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('新目录不能位于旧目录内部')
  const rel2 = path.relative(newDir, oldDir)
  if (rel2 && !rel2.startsWith('..') && !path.isAbsolute(rel2)) throw new Error('新目录不能包含旧目录')
  if (!fs.existsSync(oldDir)) throw new Error('旧存档目录不存在: ' + oldDir)
  if (fs.existsSync(newDir)) {
    const existing = fs.readdirSync(newDir)
    if (existing.length) throw new Error('新目录已存在且不为空，请选择空目录: ' + newDir)
  } else {
    fs.mkdirSync(newDir, { recursive: true })
  }

  const plan = buildMovePlan(server)
  if (!plan.length) throw new Error('没有可移动的服务器数据')

  let batUpdated = false
  const bat = batPathOf(server)
  function updateStartBat() {
    if (!fs.existsSync(bat)) return false
    const original = fs.readFileSync(bat, 'utf8')
    let next = original
    const quoted = /\s/.test(newDir) ? `"${newDir}"` : newDir
    if (/-cachedir=(?:"[^"]*"|\S+)/.test(next)) {
      next = next.replace(/-cachedir=(?:"[^"]*"|\S+)/, `-cachedir=${quoted}`)
    } else if (/zombie\.network\.GameServer\b/.test(next)) {
      next = next.replace(/zombie\.network\.GameServer\b/, `zombie.network.GameServer -cachedir=${quoted}`)
    }
    if (next !== original) {
      fs.copyFileSync(bat, `${bat}.bak-${Date.now()}`)
      fs.writeFileSync(bat, next, 'utf8')
      return true
    }
    return false
  }

  const worker = new Worker(path.join(__dirname, 'moveWorker.js'), {
    workerData: { oldDir, newDir, items: plan },
  })
  const result = await new Promise((resolve, reject) => {
    worker.on('message', (m) => {
      if (!m) return
      if (m.type === 'progress') {
        if (typeof onProgress === 'function') onProgress(m)
      } else if (m.type === 'copyDone') {
        // 复制已全部完成：立刻更新启动脚本和服务器档案，不用等旧文件删完
        batUpdated = updateStartBat()
        if (typeof onCopied === 'function') {
          onCopied({ oldCachedir: oldDir, newCachedir: newDir, batUpdated, bat })
        }
      } else if (m.type === 'done') {
        resolve(m.result)
      } else if (m.type === 'error') {
        reject(new Error(m.error))
      }
    })
    worker.on('error', (e) => reject(e))
    worker.on('exit', (code) => {
      if (code !== 0) reject(new Error('移动进程异常退出: ' + code))
    })
  })

  return {
    oldCachedir: oldDir,
    newCachedir: newDir,
    movedItems: plan.length,
    files: result.files,
    bytes: result.bytes,
    shared: isSharedCachedir(server),
    plan,
    batUpdated,
    bat,
  }
}

function parseMemArg(text, flag) {
  const m = new RegExp(`-${flag}(\\d+)([mg])?`, 'i').exec(text || '')
  if (!m) return null
  const n = parseInt(m[1], 10)
  const unit = (m[2] || 'm').toLowerCase()
  return unit === 'g' ? n * 1024 : n
}

/** 读取启动脚本中的 -Xms / -Xmx（返回 MB） */
function getMemory(server) {
  const bat = batPathOf(server)
  let text = ''
  if (fs.existsSync(bat)) text = fs.readFileSync(bat, 'utf8')
  return {
    bat,
    exists: fs.existsSync(bat),
    xmsMB: parseMemArg(text, 'Xms'),
    xmxMB: parseMemArg(text, 'Xmx'),
  }
}

/** 修改启动脚本中的 -Xms / -Xmx（单位 MB） */
function setMemory(server, xmsMB, xmxMB) {
  const xms = Math.round(Number(xmsMB))
  const xmx = Math.round(Number(xmxMB))
  if (!Number.isFinite(xms) || !Number.isFinite(xmx)) throw new Error('内存数值无效')
  if (xms < 256) throw new Error('最小内存不能低于 256MB')
  if (xmx < 256) throw new Error('最大内存不能低于 256MB')
  if (xms > xmx) throw new Error('最小内存不能大于最大内存')
  if (xmx > 65536) throw new Error('最大内存不能超过 65536MB')
  const bat = batPathOf(server)
  if (!fs.existsSync(bat)) throw new Error('找不到启动脚本: ' + bat)
  const original = fs.readFileSync(bat, 'utf8')
  let next = original
  const hasXms = /-Xms\S+/i.test(next)
  const hasXmx = /-Xmx\S+/i.test(next)
  if (hasXms) next = next.replace(/-Xms\S+/i, `-Xms${xms}m`)
  if (hasXmx) next = next.replace(/-Xmx\S+/i, `-Xmx${xmx}m`)
  if (!hasXms || !hasXmx) {
    // 插在 java.exe 参数之后（或 GameServer 之前）
    const insert = `${!hasXms ? ` -Xms${xms}m` : ''}${!hasXmx ? ` -Xmx${xmx}m` : ''}`
    if (/java\.exe"\s*/i.test(next)) {
      next = next.replace(/(java\.exe"\s*)/i, `$1${insert.trim()} `)
    } else if (/zombie\.network\.GameServer\b/.test(next)) {
      next = next.replace(/zombie\.network\.GameServer\b/, `${insert.trim()} zombie.network.GameServer`)
    } else {
      throw new Error('启动脚本格式无法识别')
    }
  }
  if (next !== original) {
    fs.copyFileSync(bat, `${bat}.bak-${Date.now()}`)
    fs.writeFileSync(bat, next, 'utf8')
  }
  return { ok: true, bat, xmsMB: xms, xmxMB: xmx, changed: next !== original }
}

module.exports = { logPath, findProcesses, status, start, stop, readLog, batPathOf, moveCachedir, isSharedCachedir, buildMovePlan, getMemory, setMemory }
