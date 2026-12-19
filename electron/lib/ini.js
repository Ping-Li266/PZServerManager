'use strict'
const fs = require('fs')
const path = require('path')
const { backupFile, readText, writeText } = require('./util')

const GROUPS = [
  { id: 'basic', name: '基础信息', keys: ['PublicName', 'PublicDescription', 'Public', 'MaxPlayers', 'Open', 'Password', 'AdminPassword', 'ServerWelcomeMessage', 'DisplayUserName', 'ShowFirstAndLastName', 'UsernameDisguises', 'HideDisguisedUserName', 'PingLimit'] },
  { id: 'network', name: '网络与端口', keys: ['DefaultPort', 'UDPPort', 'UPnP', 'SteamVAC', 'DenyLoginOnOverloadedServer', 'LoginQueueEnabled', 'LoginQueueConnectTimeout', 'MaxPacketsPerSecond', 'RCONPort', 'RCONPassword', 'server_browser_announced_ip'] },
  { id: 'gameplay', name: '玩法与安全', keys: ['PVP', 'SafetySystem', 'ShowSafety', 'SafetyToggleTimer', 'SafetyCooldownTimer', 'SafetyDisconnectDelay', 'NoFire', 'AnnounceDeath', 'AnnounceAnimalDeath', 'Faction', 'FactionDaySurvivedToCreate', 'FactionPlayersRequiredForTag', 'PlayerSafehouse', 'AdminSafehouse', 'SafehouseAllowTrepass', 'SafehouseAllowFire', 'SafehouseAllowLoot', 'SafehouseAllowRespawn', 'SafehouseDaySurvivedToClaim', 'SafeHouseRemovalTime', 'SafehouseAllowNonResidential', 'SafehousePreventsLootRespawn', 'SafehouseDisableDisguises', 'MaxSafezoneSize', 'AllowDestructionBySledgehammer', 'SledgehammerOnlyInSafehouse', 'PlayerBumpPlayer', 'PVPMeleeWhileHitReaction', 'PVPMeleeDamageModifier', 'PVPFirearmDamageModifier', 'ChatMessageCharacterLimit', 'ChatMessageSlowModeTime', 'TrashDeleteAll', 'DropOffWhiteListAfterDeath', 'MaxAccountsPerUser', 'AllowNonAsciiUsername', 'AllowCoop', 'SleepAllowed', 'SleepNeeded'] },
  { id: 'anticheat', name: '反作弊', keys: ['AntiCheatSafety', 'AntiCheatSpeed', 'AntiCheatNoClip', 'AntiCheatHit', 'AntiCheatPacketException', 'AntiCheatPacketRate', 'AntiCheatPermission', 'AntiCheatXP', 'AntiCheatSafeHouse', 'AntiCheatPlayer', 'AntiCheatChecksum'] },
  { id: 'mods', name: '模组', keys: ['Mods', 'WorkshopItems', 'Map', 'DoLuaChecksum'] },
  { id: 'misc', name: '其他', keys: ['SaveWorldEveryMinutes', 'BackupsCount', 'BackupsOnStart', 'BackupsOnVersionChange', 'BackupsPeriod', 'ResetID', 'ServerPlayerID', 'SpeedLimit', 'CarEngineAttractionModifier', 'BadWordPolicy', 'BadWordListFile', 'GoodWordListFile', 'ClientCommandFilter'] },
]

const META = {
  PublicName: ['服务器名称', '显示在服务器列表中的名称'],
  PublicDescription: ['服务器描述', ''],
  Public: ['公开到服务器列表', 'true/false'],
  MaxPlayers: ['最大玩家数', '不含管理员'],
  Open: ['允许直接注册加入', 'false 时需要管理员手动创建账号'],
  Password: ['服务器密码', '留空表示不需要密码'],
  AdminPassword: ['管理员密码', ''],
  ServerWelcomeMessage: ['欢迎消息', ''],
  PingLimit: ['Ping 限制(ms)', '0 = 不限制'],
  DefaultPort: ['主端口', 'UDP/Steam 端口'],
  UDPPort: ['UDP 端口', '通常为主端口+1'],
  UPnP: ['UPnP 端口映射', ''],
  SteamVAC: ['Steam VAC', ''],
  PVP: ['PVP', '玩家之间可以互相伤害'],
  SafetySystem: ['安全系统', '玩家可自行开关 PVP'],
  ShowSafety: ['显示安全图标', ''],
  NoFire: ['禁止生火', '营火除外'],
  AnnounceDeath: ['公告玩家死亡', ''],
  Faction: ['阵营系统', ''],
  PlayerSafehouse: ['玩家可认领安全屋', ''],
  AdminSafehouse: ['仅管理员可认领安全屋', ''],
  SafehouseAllowTrepass: ['允许他人进入安全屋', ''],
  SafehouseAllowLoot: ['允许他人拿取安全屋物资', ''],
  SafehouseAllowFire: ['允许火焰伤害安全屋', ''],
  SafehouseAllowRespawn: ['在安全屋重生', ''],
  SafehouseDaySurvivedToClaim: ['认领安全屋所需生存天数', ''],
  SafeHouseRemovalTime: ['安全屋自动移除时间(小时)', ''],
  SafehouseAllowNonResidential: ['允许认领非住宅', ''],
  SafehousePreventsLootRespawn: ['安全屋阻止物资刷新', ''],
  TrashDeleteAll: ['垃圾桶“全部销毁”按钮', 'true/false'],
  DropOffWhiteListAfterDeath: ['死亡后移除白名单', ''],
  MaxAccountsPerUser: ['每个 Steam 用户最大账号数', '0 = 不限制'],
  AllowNonAsciiUsername: ['允许非 ASCII 用户名', ''],
  DoLuaChecksum: ['Lua 校验', '客户端文件不一致时踢出'],
  Mods: ['模组加载 ID 列表', '分号分隔'],
  WorkshopItems: ['创意工坊物品 ID 列表', '分号分隔'],
  Map: ['地图', ''],
  AntiCheatSafety: ['安全系统检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatSpeed: ['速度检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatNoClip: ['穿墙检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatHit: ['命中检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatPacketException: ['数据包异常检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatPacketRate: ['数据包速率检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatPermission: ['权限检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatXP: ['经验检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatSafeHouse: ['安全屋检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatPlayer: ['玩家检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  AntiCheatChecksum: ['校验和检测', '1 封禁 / 2 踢出 / 3 仅记录 / 4 关闭'],
  SaveWorldEveryMinutes: ['定时保存世界(分钟)', '0 = 不使用'],
  BackupsCount: ['备份保留数量', ''],
  BackupsOnStart: ['启动时备份', ''],
  BackupsOnVersionChange: ['版本变化时备份', ''],
  BackupsPeriod: ['定时备份周期(分钟)', '0 = 关闭'],
}

const BOOL_KEYS = new Set(['Public', 'Open', 'UPnP', 'SteamVAC', 'PVP', 'SafetySystem', 'ShowSafety', 'NoFire', 'AnnounceDeath', 'AnnounceAnimalDeath', 'Faction', 'PlayerSafehouse', 'AdminSafehouse', 'SafehouseAllowTrepass', 'SafehouseAllowFire', 'SafehouseAllowLoot', 'SafehouseAllowRespawn', 'SafehouseAllowNonResidential', 'SafehousePreventsLootRespawn', 'SafehouseDisableDisguises', 'AllowDestructionBySledgehammer', 'SledgehammerOnlyInSafehouse', 'PlayerBumpPlayer', 'PVPMeleeWhileHitReaction', 'TrashDeleteAll', 'DropOffWhiteListAfterDeath', 'AllowNonAsciiUsername', 'AllowCoop', 'SleepAllowed', 'SleepNeeded', 'DoLuaChecksum', 'DenyLoginOnOverloadedServer', 'LoginQueueEnabled', 'BackupsOnStart', 'BackupsOnVersionChange'])

const NUMBER_KEYS = new Set(['MaxPlayers', 'PingLimit', 'DefaultPort', 'UDPPort', 'LoginQueueConnectTimeout', 'MaxPacketsPerSecond', 'RCONPort', 'SafetyToggleTimer', 'SafetyCooldownTimer', 'SafetyDisconnectDelay', 'FactionDaySurvivedToCreate', 'FactionPlayersRequiredForTag', 'SafehouseDaySurvivedToClaim', 'SafeHouseRemovalTime', 'MaxSafezoneSize', 'PVPMeleeDamageModifier', 'PVPFirearmDamageModifier', 'ChatMessageCharacterLimit', 'ChatMessageSlowModeTime', 'MaxAccountsPerUser', 'SaveWorldEveryMinutes', 'BackupsCount', 'BackupsPeriod', 'ResetID', 'SpeedLimit', 'CarEngineAttractionModifier'])

const ANTICHEAT_KEYS = new Set(GROUPS.find((g) => g.id === 'anticheat').keys)

function iniPath(server) {
  return path.join(server.cachedir, 'Server', `${server.servername}.ini`)
}

function parseLines(text) {
  const lines = text.split(/\r?\n/)
  const entries = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const m = /^\s*([A-Za-z0-9_]+)\s*=(.*)$/.exec(raw)
    if (!m) continue
    const key = m[1]
    const value = m[2].trim()
    entries.push({ key, value, line: i, raw })
  }
  return entries
}

function keyType(key) {
  if (BOOL_KEYS.has(key)) return 'bool'
  if (ANTICHEAT_KEYS.has(key)) return 'anticheat'
  if (NUMBER_KEYS.has(key)) return 'number'
  return 'string'
}

function readIni(server) {
  const file = iniPath(server)
  if (!fs.existsSync(file)) return { file, exists: false, entries: [], groups: GROUPS }
  const text = readText(file)
  const entries = parseLines(text)
  const map = new Map(entries.map((e) => [e.key, e]))
  const used = new Set()
  const groups = GROUPS.map((g) => {
    const items = []
    for (const key of g.keys) {
      used.add(key)
      const e = map.get(key)
      const meta = META[key] || [key, '']
      items.push({
        key,
        label: meta[0],
        tooltip: meta[1],
        value: e ? e.value : '',
        present: !!e,
        type: keyType(key),
      })
    }
    return { ...g, items }
  })
  // 未归类的键统一放到“其他未分类”
  const others = []
  for (const e of entries) {
    if (used.has(e.key)) continue
    const meta = META[e.key] || [e.key, '']
    others.push({
      key: e.key,
      label: meta[0],
      tooltip: meta[1],
      value: e.value,
      present: true,
      type: keyType(e.key),
    })
  }
  if (others.length) groups.push({ id: 'other', name: '其他未分类', keys: others.map((o) => o.key), items: others })
  return { file, exists: true, entries, groups }
}

/** 逐行替换，保留注释、顺序；新键追加到文件末尾 */
function writeIni(server, changes) {
  const file = iniPath(server)
  if (!fs.existsSync(file)) throw new Error('找不到配置文件: ' + file)
  backupFile(file)
  const text = readText(file)
  const lines = text.split(/\r?\n/)
  let changed = 0
  const pending = new Map(Object.entries(changes))
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*([A-Za-z0-9_]+)\s*=)(.*)$/.exec(lines[i])
    if (!m) continue
    const key = m[2]
    if (pending.has(key)) {
      const val = String(pending.get(key)).replace(/[\r\n]/g, '')
      if (lines[i] !== `${m[1]}${val}`) {
        lines[i] = `${m[1]}${val}`
        changed++
      }
      pending.delete(key)
    }
  }
  for (const [key, val] of pending) {
    const v = String(val).replace(/[\r\n]/g, '')
    const idx = lines.findIndex((l) => l === '')
    lines.push(`${key}=${v}`)
    changed++
  }
  writeText(file, lines.join('\r\n'))
  return { changed, file }
}

function extractModLists(server) {
  const { entries } = readIni(server)
  const map = new Map(entries.map((e) => [e.key, e.value]))
  const mods = (map.get('Mods') || '').split(';').map((s) => s.trim()).filter(Boolean)
  const workshop = (map.get('WorkshopItems') || '').split(';').map((s) => s.trim()).filter(Boolean)
  return { mods, workshop }
}

module.exports = { iniPath, readIni, writeIni, extractModLists, GROUPS, META }
