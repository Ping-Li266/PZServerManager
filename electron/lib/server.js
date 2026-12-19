'use strict'
const fs = require('fs')
const path = require('path')
const { spawn, execFile } = require('child_process')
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

/**
 * 移动服务器存档目录（cachedir）：
 *  - 要求服务器已停止
 *  - 复制原 cachedir 下所有内容到新目录，确认后删除旧内容
 *  - 更新服务器档案
 *  - 如果启动脚本里写死了 -cachedir=... 则同步更新；没有则追加到 java 命令行
 */
async function moveCachedir(server, newPathRaw) {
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

  const entries = fs.readdirSync(oldDir)
  for (const name of entries) {
    const src = path.join(oldDir, name)
    const dst = path.join(newDir, name)
    fs.cpSync(src, dst, { recursive: true, force: true })
  }

  // 校验：新目录里至少要有同样的顶层条目
  const copied = fs.readdirSync(newDir)
  const missing = entries.filter((e) => !copied.includes(e))
  if (missing.length) throw new Error('复制校验失败，缺少: ' + missing.join(', '))

  // 复制成功后再删除旧目录内容
  for (const name of entries) {
    fs.rmSync(path.join(oldDir, name), { recursive: true, force: true })
  }

  // 更新启动脚本中的 -cachedir
  let batUpdated = false
  const bat = batPathOf(server)
  if (fs.existsSync(bat)) {
    const original = fs.readFileSync(bat, 'utf8')
    let next = original
    if (/-cachedir=\S+/.test(next)) {
      next = next.replace(/-cachedir=\S+/, `-cachedir=${newDir}`)
    } else if (/zombie\.network\.GameServer\b/.test(next)) {
      next = next.replace(/zombie\.network\.GameServer\b/, `zombie.network.GameServer -cachedir=${newDir}`)
    }
    if (next !== original) {
      fs.copyFileSync(bat, `${bat}.bak-${Date.now()}`)
      fs.writeFileSync(bat, next, 'utf8')
      batUpdated = true
    }
  }

  return { oldCachedir: oldDir, newCachedir: newDir, movedItems: entries.length, batUpdated, bat: bat }
}

module.exports = { logPath, findProcesses, status, start, stop, readLog, batPathOf, moveCachedir }
