'use strict'
const fs = require('fs')
const path = require('path')
const { writeIni, extractModLists } = require('./ini')
const { readText } = require('./util')

const WORKSHOP_ROOTS = [
  'F:\\Platform\\Steam\\steamapps\\workshop\\content\\108600',
  'F:\\Platform\\Steam\\steamapps\\common\\Project Zomboid Dedicated Server\\steamapps\\workshop\\content\\108600',
]

/** 扫描本机工坊目录，建立 workshopId -> [{modId, name}] 和 modId -> info 的索引 */
function scanWorkshop() {
  const byWorkshop = new Map()
  const byModId = new Map()
  for (const root of WORKSHOP_ROOTS) {
    if (!fs.existsSync(root)) continue
    let dirs = []
    try {
      dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())
    } catch (e) {
      continue
    }
    for (const d of dirs) {
      const wsId = d.name
      const itemDir = path.join(root, wsId)
      const mods = []
      const walk = (dir, depth) => {
        if (depth > 4) return
        let ents = []
        try {
          ents = fs.readdirSync(dir, { withFileTypes: true })
        } catch (e) {
          return
        }
        for (const ent of ents) {
          const full = path.join(dir, ent.name)
          if (ent.isDirectory()) {
            walk(full, depth + 1)
          } else if (ent.name === 'mod.info') {
            const text = readText(full) || ''
            const id = (/^id\s*=\s*(.+)$/m.exec(text) || [])[1]
            const name = (/^name\s*=\s*(.+)$/m.exec(text) || [])[1]
            const require = (/^require\s*=\s*(.+)$/m.exec(text) || [])[1] || ''
            if (id) {
              const info = { modId: id.trim(), name: (name || id).trim(), workshopId: wsId, require: require.trim() }
              mods.push(info)
              if (!byModId.has(info.modId)) byModId.set(info.modId, info)
            }
          }
        }
      }
      walk(itemDir, 0)
      // 同一工坊物品可能有多个版本目录的 mod.info，按 modId 去重
      const uniq = []
      const seen = new Set()
      for (const m of mods) {
        if (seen.has(m.modId)) continue
        seen.add(m.modId)
        uniq.push(m)
      }
      if (uniq.length) byWorkshop.set(wsId, uniq)
    }
  }
  return { byWorkshop, byModId }
}

function analyze(server) {
  const { mods, workshop } = extractModLists(server)
  const { byWorkshop, byModId } = scanWorkshop()
  const wsSet = new Set(workshop)
  const modItems = mods.map((m) => {
    const info = byModId.get(m)
    return { modId: m, known: !!info, name: info ? info.name : '', workshopId: info ? info.workshopId : '' }
  })
  const wsItems = workshop.map((w) => {
    const info = byWorkshop.get(w) || []
    return { workshopId: w, known: info.length > 0, mods: info.map((i) => i.modId), name: info.map((i) => i.name).join(' / ') }
  })
  // 依赖检查：Mods 里的 Mod 依赖的其它 Mod 是否也在 Mods 里（未在 byModId 的忽略）
  const warnings = []
  for (const m of modItems) {
    const info = byModId.get(m.modId)
    if (!info) continue
    const req = String(info.require || '').split(',').map((s) => s.trim().replace(/^\\/, '')).filter(Boolean)
    for (const r of req) {
      if (!mods.includes(r)) {
        const rInfo = byModId.get(r)
        if (rInfo) warnings.push(`Mod ${m.modId} 依赖 ${r}（当前 Mods= 中缺失）`)
      }
    }
  }
  for (const w of wsItems) {
    if (!w.known) warnings.push(`工坊物品 ${w.workshopId} 在本机工坊目录中不存在（可能已取消订阅/被作者删除）`)
  }
  return { modItems, wsItems, warnings, mods, workshop }
}

function removeMissing(server) {
  const { byWorkshop } = scanWorkshop()
  const { mods, workshop } = extractModLists(server)
  const missingWs = workshop.filter((w) => !byWorkshop.has(w))
  const missingSet = new Set(missingWs)
  const { byModId } = scanWorkshop()
  const nextWs = workshop.filter((w) => !missingSet.has(w))
  const nextMods = mods.filter((m) => {
    const info = byModId.get(m)
    if (!info) return true
    return !missingSet.has(info.workshopId)
  })
  writeIni(server, { Mods: nextMods.join(';'), WorkshopItems: nextWs.join(';') })
  return { removedWorkshop: missingWs, mods: nextMods, workshop: nextWs }
}

module.exports = { scanWorkshop, analyze, removeMissing }
