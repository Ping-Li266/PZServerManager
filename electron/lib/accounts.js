'use strict'
const fs = require('fs')
const path = require('path')
const bcrypt = require('bcryptjs')
const initSqlJs = require('sql.js')
const { backupFile } = require('./util')

let SQLPromise = null
function getSQL() {
  if (!SQLPromise) {
    SQLPromise = initSqlJs({
      locateFile: (file) => {
        try {
          return require.resolve('sql.js/dist/' + file)
        } catch (e) {
          return path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', file)
        }
      },
    })
  }
  return SQLPromise
}

function dbPath(server) {
  return path.join(server.cachedir, 'db', `${server.servername}.db`)
}

async function withDb(server, fn) {
  const file = dbPath(server)
  if (!fs.existsSync(file)) throw new Error('找不到账号数据库: ' + file)
  const SQL = await getSQL()
  const data = fs.readFileSync(file)
  const db = new SQL.Database(new Uint8Array(data))
  try {
    const result = await fn(db)
    return result
  } finally {
    db.close()
  }
}

async function withWritableDb(server, fn) {
  const file = dbPath(server)
  if (!fs.existsSync(file)) throw new Error('找不到账号数据库: ' + file)
  const SQL = await getSQL()
  const data = fs.readFileSync(file)
  const db = new SQL.Database(new Uint8Array(data))
  try {
    const result = await fn(db)
    const out = db.export()
    backupFile(file)
    fs.writeFileSync(file, Buffer.from(out))
    return result
  } finally {
    db.close()
  }
}

function all(db, sql, params = []) {
  const stmt = db.prepare(sql)
  stmt.bind(params)
  const rows = []
  while (stmt.step()) rows.push(stmt.getAsObject())
  stmt.free()
  return rows
}

async function list(server) {
  return withDb(server, (db) => {
    const roles = all(db, 'SELECT id, name, description FROM role ORDER BY id')
    const roleMap = new Map(roles.map((r) => [r.id, r.name]))
    const accounts = all(
      db,
      'SELECT id, world, username, password, lastConnection, role, authType, steamid FROM whitelist ORDER BY id'
    ).map((a) => ({
      id: a.id,
      username: a.username,
      passwordHash: a.password || '',
      hasPassword: !!(a.password && String(a.password).length > 0),
      lastConnection: a.lastConnection || '',
      role: a.role,
      roleName: roleMap.get(a.role) || String(a.role),
      authType: a.authType,
      steamid: a.steamid || '',
      isAdmin: a.role === 7,
    }))
    const bannedIds = all(db, 'SELECT steamid, reason FROM bannedid')
    const bannedIps = all(db, 'SELECT ip, username, reason FROM bannedip')
    const userlog = all(db, 'SELECT id, username, type, text, issuedBy, lastUpdate FROM userlog ORDER BY id DESC LIMIT 50')
    return { accounts, roles, bannedIds, bannedIps, userlog }
  })
}

async function add(server, { username, password, role, steamid }) {
  if (!username || !String(username).trim()) throw new Error('用户名不能为空')
  return withWritableDb(server, (db) => {
    const dup = all(db, 'SELECT id FROM whitelist WHERE lower(username) = lower(?)', [username.trim()])
    if (dup.length) throw new Error('用户名已存在: ' + username)
    const hash = hashPassword(password)
    const stmt = db.prepare(
      'INSERT INTO whitelist (world, username, password, lastConnection, role, authType, googleKey, steamid, ownerid, displayName) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    stmt.run([server.servername, username.trim(), hash, '', Number(role) || 2, 1, null, steamid || null, null, null])
    stmt.free()
    return { ok: true }
  })
}

async function update(server, id, { role, password, username }) {
  return withWritableDb(server, (db) => {
    const rows = all(db, 'SELECT * FROM whitelist WHERE id = ?', [Number(id)])
    if (!rows.length) throw new Error('账号不存在')
    const sets = []
    const params = []
    if (role !== undefined) {
      sets.push('role = ?')
      params.push(Number(role))
    }
    if (password !== undefined && password !== '') {
      sets.push('password = ?')
      params.push(hashPassword(password))
    }
    if (username !== undefined && String(username).trim()) {
      sets.push('username = ?')
      params.push(String(username).trim())
    }
    if (!sets.length) return { ok: true, changed: 0 }
    params.push(Number(id))
    const stmt = db.prepare(`UPDATE whitelist SET ${sets.join(', ')} WHERE id = ?`)
    stmt.run(params)
    stmt.free()
    return { ok: true }
  })
}

async function removeAccount(server, id) {
  return withWritableDb(server, (db) => {
    const rows = all(db, 'SELECT username, role FROM whitelist WHERE id = ?', [Number(id)])
    if (!rows.length) throw new Error('账号不存在')
    const stmt = db.prepare('DELETE FROM whitelist WHERE id = ?')
    stmt.run([Number(id)])
    stmt.free()
    return { ok: true }
  })
}

const DEFAULT_PASSWORD = '123456'
// PZ 的密码校验用的是 PZcrypt.hash(password)（固定 salt），
// 必须用同样的 salt 生成哈希，否则游戏登录会提示密码错误。
const PZ_SALT = '$2a$12$O/BFHoDFPrfFaNPAACmWpu'

function hashPassword(password) {
  return bcrypt.hashSync(String(password || ''), PZ_SALT)
}

async function resetToDefault(server, id) {
  return withWritableDb(server, (db) => {
    const rows = all(db, 'SELECT id FROM whitelist WHERE id = ?', [Number(id)])
    if (!rows.length) throw new Error('账号不存在')
    const stmt = db.prepare('UPDATE whitelist SET password = ? WHERE id = ?')
    stmt.run([hashPassword(DEFAULT_PASSWORD), Number(id)])
    stmt.free()
    return { ok: true, password: DEFAULT_PASSWORD }
  })
}

async function resetAllToDefault(server) {
  return withWritableDb(server, (db) => {
    const rows = all(db, 'SELECT id FROM whitelist')
    const hash = hashPassword(DEFAULT_PASSWORD)
    const stmt = db.prepare('UPDATE whitelist SET password = ?')
    stmt.run([hash])
    stmt.free()
    return { ok: true, count: rows.length, password: DEFAULT_PASSWORD }
  })
}

async function wipePlayers(server) {
  return withWritableDb(server, (db) => {
    const stmt = db.prepare("DELETE FROM whitelist WHERE lower(username) != 'admin' AND role != 7")
    stmt.run()
    stmt.free()
    const left = all(db, 'SELECT id, username, role FROM whitelist')
    return { removed: true, remaining: left }
  })
}

module.exports = { dbPath, list, add, update, removeAccount, wipePlayers, resetToDefault, resetAllToDefault, DEFAULT_PASSWORD }
