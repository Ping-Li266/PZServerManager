'use strict'
const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

function ts() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function backupFile(file) {
  if (!fs.existsSync(file)) return null
  const bak = `${file}.bak-${ts()}`
  fs.copyFileSync(file, bak)
  return bak
}

function readText(file) {
  if (!fs.existsSync(file)) return null
  let buf = fs.readFileSync(file)
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8')
  }
  return buf.toString('utf8')
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
}

function ps(script) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) resolve({ ok: false, out: stdout || '', err: String(stderr || err.message) })
        else resolve({ ok: true, out: stdout || '', err: stderr || '' })
      }
    )
  })
}

async function runPowerShell(script) {
  return ps(script)
}

/** 列出所有 java.exe 进程及其命令行 */
async function listJavaProcesses() {
  const script =
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " +
    "Get-CimInstance Win32_Process -Filter \"Name='java.exe'\" | " +
    "Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"
  const r = await ps(script)
  if (!r.ok && !r.out) return []
  try {
    const txt = (r.out || '').trim()
    if (!txt) return []
    const parsed = JSON.parse(txt)
    const arr = Array.isArray(parsed) ? parsed : [parsed]
    return arr.map((p) => ({ pid: p.ProcessId, cmd: p.CommandLine || '' }))
  } catch (e) {
    return []
  }
}

function escapePs(s) {
  return String(s).replace(/'/g, "''")
}

module.exports = { ts, backupFile, readText, writeText, runPowerShell, listJavaProcesses, escapePs }
