'use strict'
const { parentPort, workerData } = require('worker_threads')
const fs = require('fs')
const fsp = fs.promises
const path = require('path')

const { oldDir, newDir, items } = workerData

async function collect(absPath, relPath, out) {
  let st
  try {
    st = await fsp.stat(absPath)
  } catch (e) {
    return
  }
  if (st.isDirectory()) {
    let ents = []
    try {
      ents = await fsp.readdir(absPath, { withFileTypes: true })
    } catch (e) {
      return
    }
    for (const ent of ents) {
      await collect(path.join(absPath, ent.name), path.join(relPath, ent.name), out)
    }
  } else {
    out.push({ rel: relPath, size: st.size })
  }
}

async function main() {
  const files = []
  for (const it of items) {
    const src = path.join(oldDir, it.rel)
    if (!fs.existsSync(src)) continue
    await collect(src, it.rel, files)
  }
  const total = files.reduce((n, f) => n + f.size, 0)
  let done = 0
  let lastReport = 0
  const createdDirs = new Set()
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    const dst = path.join(newDir, f.rel)
    const dir = path.dirname(dst)
    if (!createdDirs.has(dir)) {
      await fsp.mkdir(dir, { recursive: true })
      createdDirs.add(dir)
    }
    await fsp.copyFile(path.join(oldDir, f.rel), dst)
    done += f.size
    const now = Date.now()
    if (now - lastReport > 300 || i === files.length - 1) {
      lastReport = now
      parentPort.postMessage({
        type: 'progress',
        phase: 'copy',
        done,
        total,
        percent: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100,
        current: f.rel,
        filesDone: i + 1,
        filesTotal: files.length,
      })
    }
  }

  parentPort.postMessage({ type: 'copyDone' })

  // 删除旧内容（仅非 copyOnly 的项）
  const delItems = items.filter((it) => !it.copyOnly)
  for (let i = 0; i < delItems.length; i++) {
    const it = delItems[i]
    parentPort.postMessage({
      type: 'progress',
      phase: 'delete',
      percent: Math.round((i / Math.max(1, delItems.length)) * 100),
      current: it.rel,
      deleting: true,
    })
    await fsp.rm(path.join(oldDir, it.rel), { recursive: true, force: true })
    parentPort.postMessage({
      type: 'progress',
      phase: 'delete',
      percent: Math.round(((i + 1) / Math.max(1, delItems.length)) * 100),
      current: it.rel,
    })
  }

  parentPort.postMessage({ type: 'done', result: { movedItems: items.length, files: files.length, bytes: total } })
}

main().catch((e) => {
  parentPort.postMessage({ type: 'error', error: String(e && e.message ? e.message : e) })
})
