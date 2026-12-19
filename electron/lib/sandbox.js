'use strict'
const fs = require('fs')
const path = require('path')
const { backupFile, readText, writeText } = require('./util')

function sandboxPath(server) {
  return path.join(server.cachedir, 'Server', `${server.servername}_SandboxVars.lua`)
}

const LABELS = {
  VERSION: '版本', Zombies: '僵尸数量', Dist: '分布', PopulationMultiplier: '人口倍率', PopulationStartMultiplier: '开局人口倍率', PopulationPeakMultiplier: '峰值人口倍率', PopulationPeakDay: '人口峰值日', RespawnHours: '刷新间隔(小时)', RespawnUnseenHours: '未见刷新(小时)', RespawnMultiplier: '刷新比例', RedistributeHours: '重新分配间隔(小时)', FollowSoundDistance: '跟随声音距离', RallyGroupSize: '聚集规模', RallyGroupSplit: '聚集分裂', RallyGroupSizeVariance: '聚集规模波动', RallyTravelDistance: '聚集移动距离', RallyGroupSeparation: '聚集间隔', RallyGroupRadius: '聚集半径', DayLength: '白昼长度', StartYear: '起始年份', StartMonth: '起始月份', StartDay: '起始日期', StartTime: '起始时间', WaterShut: '停水时间', ElecShut: '停电时间', WaterShutModifier: '停水修正', ElecShutModifier: '停电修正', FoodLootNew: '食物物资', LiteratureLootNew: '书籍物资', MedicalLootNew: '医疗物资', WeaponLootNew: '武器物资', ToolsLootNew: '工具物资', OtherLootNew: '其他物资', ClothingLootNew: '衣物物资', SurvivalGearLootNew: '生存装备物资', MechanicsLootNew: '机械物资', SkillLoot: '技能书物资', XpMultiplier: '经验倍率', Temperature: '温度', Rain: '降雨', ErosionSpeed: '侵蚀速度', ErosionDays: '侵蚀天数', Farming: '农业', PlantAbundance: '植物丰度', NatureAbundance: '自然丰度', WaterAbundance: '水源丰度', FishAbundance: '鱼类丰度', CompostTime: '堆肥时间', StatsDecrease: '属性衰减', AlcoholLoot: '酒类物资', GeneratorSpawning: '发电机刷新', GeneratorFuelConsumption: '发电机油耗', GeneratorDay: '发电机发电天数', Alarm: '警报', LockedHouses: '锁门房屋', AnnotatedMapChance: '标记地图概率', CarSpawnRate: '车辆生成率', CarAlarm: '车辆警报', CarGeneralCondition: '车辆整体状态', CarWrecks: '车辆残骸', CarGas: '车辆汽油', VehicleEasyUse: '车辆轻松使用', ZombieAttractionMultiplier: '僵尸吸引倍率', VehicleHots: '车辆热点', ZombiesCanCrawl: '僵尸可爬行', ZombieCrawl: '僵尸爬行', HitVariance: '命中浮动', InjuryType: '受伤类型', MultiHitZombies: '多目标攻击', RearAttack: '背后攻击', ZombieLore: '僵尸设定', ZombieHorde: '僵尸尸潮', KidsFriendly: '儿童友好', EnableSnow: '启用雪', SnowOnGround: '地面积雪', Fog: '雾', EnableToxicFog: '毒雾', ClimateCycle: '气候周期', Fishing: '钓鱼', CookingTimeMultiplier: '烹饪时间倍率', BlockFreeze: '冻结' }

const GROUPS = [
  { id: 'world', name: '世界与时间', keys: ['VERSION', 'DayLength', 'StartYear', 'StartMonth', 'StartDay', 'StartTime', 'WaterShut', 'ElecShut', 'WaterShutModifier', 'ElecShutModifier', 'ErosionSpeed', 'ErosionDays', 'ClimateCycle', 'EnableSnow', 'SnowOnGround', 'Fog', 'EnableToxicFog', 'Temperature', 'Rain'] },
  { id: 'zombies', name: '僵尸与刷新', keys: ['Zombies', 'Dist', 'PopulationMultiplier', 'PopulationStartMultiplier', 'PopulationPeakMultiplier', 'PopulationPeakDay', 'RespawnHours', 'RespawnUnseenHours', 'RespawnMultiplier', 'RedistributeHours', 'FollowSoundDistance', 'RallyGroupSize', 'RallyGroupSplit', 'RallyGroupSizeVariance', 'RallyTravelDistance', 'RallyGroupSeparation', 'RallyGroupRadius', 'ZombiesCanCrawl', 'ZombieCrawl', 'HitVariance', 'InjuryType', 'MultiHitZombies', 'RearAttack', 'ZombieLore', 'ZombieHorde', 'ZombieAttractionMultiplier'] },
  { id: 'loot', name: '物资与刷新', keys: ['FoodLootNew', 'LiteratureLootNew', 'MedicalLootNew', 'WeaponLootNew', 'ToolsLootNew', 'OtherLootNew', 'ClothingLootNew', 'SurvivalGearLootNew', 'MechanicsLootNew', 'SkillLoot', 'AlcoholLoot', 'GeneratorSpawning', 'GeneratorFuelConsumption', 'GeneratorDay', 'Alarm', 'LockedHouses', 'AnnotatedMapChance'] },
  { id: 'player', name: '角色与技能', keys: ['XpMultiplier', 'Farming', 'PlantAbundance', 'NatureAbundance', 'WaterAbundance', 'FishAbundance', 'CompostTime', 'StatsDecrease', 'Fishing', 'CookingTimeMultiplier', 'KidsFriendly', 'BlockFreeze'] },
  { id: 'vehicle', name: '车辆', keys: ['CarSpawnRate', 'CarAlarm', 'CarGeneralCondition', 'CarWrecks', 'CarGas', 'VehicleEasyUse'] },
]

function parseLuaTable(text) {
  const entries = []
  const lines = text.split(/\r?\n/)
  let depth = 0
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const open = (raw.match(/\{/g) || []).length
    const close = (raw.match(/\}/g) || []).length
    if (depth === 1) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)(,?)\s*$/.exec(raw)
      if (m) {
        const key = m[1]
        let val = m[2].trim()
        let type = 'string'
        const s = val.replace(/,$/, '').trim()
        if (/^true$|^false$/i.test(s)) type = 'bool'
        else if (/^-?\d+(\.\d+)?$/.test(s)) type = 'number'
        else if (/^".*"$|^'.*'$/.test(s)) { type = 'string'; val = s.slice(1, -1) }
        entries.push({ key, value: s, line: i, type, raw })
      }
    }
    depth += open - close
  }
  return entries
}

function readSandbox(server) {
  const file = sandboxPath(server)
  if (!fs.existsSync(file)) return { file, exists: false, groups: GROUPS.map((g) => ({ ...g, items: [] })), entries: [] }
  const text = readText(file)
  const entries = parseLuaTable(text)
  const map = new Map(entries.map((e) => [e.key, e]))
  const used = new Set()
  const groups = GROUPS.map((g) => {
    const items = []
    for (const key of g.keys) {
      used.add(key)
      const e = map.get(key)
      if (!e) continue
      items.push({ key, label: LABELS[key] || key, value: stripValue(e.value, e.type), type: e.type, line: e.line, present: true })
    }
    return { ...g, items }
  })
  const others = entries.filter((e) => !used.has(e.key)).map((e) => ({ key: e.key, label: LABELS[e.key] || e.key, value: stripValue(e.value, e.type), type: e.type, line: e.line, present: true }))
  if (others.length) groups.push({ id: 'other', name: '其他', keys: others.map((o) => o.key), items: others })
  return { file, exists: true, groups, entries }
}

function stripValue(v, type) {
  if (type === 'string') return v.replace(/^["']|["']$/g, '')
  return v
}

function writeSandbox(server, changes) {
  const file = sandboxPath(server)
  if (!fs.existsSync(file)) throw new Error('找不到沙盒配置文件: ' + file)
  backupFile(file)
  const text = readText(file)
  const lines = text.split(/\r?\n/)
  const entries = parseLuaTable(text)
  const byKey = new Map(entries.map((e) => [e.key, e]))
  let changed = 0
  for (const [key, newVal] of Object.entries(changes)) {
    const e = byKey.get(key)
    if (!e) continue
    let serialized
    if (e.type === 'bool') serialized = (String(newVal) === 'true' || newVal === true) ? 'true' : 'false'
    else if (e.type === 'number') {
      const n = Number(newVal)
      if (Number.isNaN(n)) continue
      serialized = String(n)
    } else serialized = JSON.stringify(String(newVal))
    const indent = (e.raw.match(/^(\s*)/) || ['', '    '])[1]
    const newLine = `${indent}${key} = ${serialized},`
    if (lines[e.line] !== newLine) {
      lines[e.line] = newLine
      changed++
    }
  }
  writeText(file, lines.join('\r\n'))
  return { changed, file }
}

module.exports = { sandboxPath, readSandbox, writeSandbox }
