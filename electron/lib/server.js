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

module.exports = { logPath, findProcesses, status, start, stop, readLog, batPathOf }
