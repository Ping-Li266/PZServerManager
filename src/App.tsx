import React, { useEffect, useMemo, useRef, useState } from 'react'

declare global {
  interface Window {
    pz: any
  }
}

async function call(p: Promise<any>) {
  const r = await p
  if (!r || r.ok === false) throw new Error((r && r.error) || '操作失败')
  return r.data
}

const TABS = [
  { id: 'overview', name: '概览' },
  { id: 'settings', name: '服务器设置' },
  { id: 'sandbox', name: '沙盒设置' },
  { id: 'mods', name: '模组' },
  { id: 'accounts', name: '账号' },
  { id: 'saves', name: '存档/备份' },
  { id: 'logs', name: '日志' },
]

function fmtSize(n: number) {
  if (n == null) return '-'
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
}

function fmtTime(t: string) {
  if (!t) return '-'
  try {
    const d = new Date(t)
    if (isNaN(d.getTime())) return t
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  } catch {
    return t
  }
}

export default function App() {
  const [servers, setServers] = useState<any[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<'server' | 'client'>('server')
  const [statusMap, setStatusMap] = useState<Record<string, any>>({})
  const [tab, setTab] = useState('overview')
  const [toast, setToast] = useState<{ msg: string; type: string } | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [defaults, setDefaults] = useState<any>({})
  const [busy, setBusy] = useState(false)
  const [candidates, setCandidates] = useState<any[]>([])
  const [bats, setBats] = useState<any[]>([])
  const [installs, setInstalls] = useState<string[]>([])
  const [scanMsg, setScanMsg] = useState('')
  const [form, setForm] = useState<any>({
    name: '',
    servername: '',
    cachedir: '',
    serverDir: '',
    port: 16265,
    bat: '',
  })

  const showToast = (msg: string, type = 'ok') => {
    setToast({ msg, type })
    window.setTimeout(() => setToast((t) => (t && t.msg === msg ? null : t)), 4000)
  }

  const loadServers = async () => {
    const list = await call(window.pz.profiles.list())
    setServers(list)
    if (!selectedId && list.length) setSelectedId(list[0].id)
    return list
  }

  useEffect(() => {
    window.pz.app.defaults().then((r: any) => r.ok && setDefaults(r.data))
    loadServers().catch((e) => showToast(e.message, 'error'))
  }, [])

  const selected = servers.find((s) => s.id === selectedId) || null

  const refreshStatus = async () => {
    const list = await call(window.pz.profiles.list())
    const next: Record<string, any> = {}
    for (const s of list) {
      try {
        next[s.id] = await call(window.pz.server.status(s.id))
      } catch (e) {
        next[s.id] = { running: false, pids: [] }
      }
    }
    setStatusMap(next)
  }

  useEffect(() => {
    refreshStatus().catch(() => {})
    const t = window.setInterval(() => refreshStatus().catch(() => {}), 4000)
    return () => window.clearInterval(t)
  }, [])

  const doAction = async (promise: Promise<any>, okMsg: string) => {
    setBusy(true)
    try {
      await call(promise)
      showToast(okMsg)
      setTimeout(() => refreshStatus().catch(() => {}), 600)
    } catch (e: any) {
      showToast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const openAdd = () => {
    const ports = new Set(servers.map((s) => s.ports?.default))
    let port = 16261
    while (ports.has(port)) port += 2
    setCandidates([])
    setBats([])
    setInstalls([])
    setScanMsg('')
    setForm({
      name: '',
      servername: '',
      cachedir: defaults.cachedir || '',
      serverDir: defaults.serverDir || '',
      port,
      bat: '',
    })
    setShowAdd(true)
  }

  const normPath = (p: string) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

  const scanBatsFor = async (dir: string, cachedir: string, servername: string) => {
    if (!dir) return
    try {
      const r = await call(window.pz.discover.serverDir(dir))
      setBats(r.bats || [])
      if (!r.valid) setScanMsg('该目录看起来不是服务器安装目录（缺少 java/projectzomboid.jar 或 jre64）')
      if (r.bats && r.bats.length) {
        const want = normPath(cachedir)
        let best = r.bats.find((b: any) => b.servername === servername && normPath(b.cachedir) === want)
        if (!best) best = r.bats.find((b: any) => b.servername === servername)
        if (!best && r.bats.length === 1) best = r.bats[0]
        if (best) setForm((prev: any) => ({ ...prev, bat: best.file }))
      }
    } catch (e: any) {
      setScanMsg(e.message)
    }
  }

  const scanCachedirHandler = async (dir: string) => {
    setScanMsg('正在扫描存档…')
    try {
      const r = await call(window.pz.discover.cachedir(dir))
      setCandidates(r.candidates || [])
      setScanMsg(r.candidates?.length ? `找到 ${r.candidates.length} 个服务器存档，点击下面一项自动填入` : '没有在 Server 目录下找到服务器配置（*.ini）')
    } catch (e: any) {
      setScanMsg(e.message)
    }
  }

  const applyCandidate = async (c: any) => {
    setForm((prev: any) => ({
      ...prev,
      servername: c.servername,
      name: prev.name || c.servername,
      cachedir: c.cachedir,
      port: c.defaultPort || prev.port,
    }))
    if (form.serverDir) await scanBatsFor(form.serverDir, c.cachedir, c.servername)
  }

  const autoDetectServerDir = async () => {
    try {
      const list = await call(window.pz.discover.findInstalls())
      setInstalls(list || [])
      if (!list || !list.length) {
        setScanMsg('没有自动找到服务器安装目录，请手动浏览选择（含 jre64 和 StartServer64.bat 的文件夹）')
      } else if (list.length === 1) {
        setForm((prev: any) => ({ ...prev, serverDir: list[0] }))
        await scanBatsFor(list[0], form.cachedir, form.servername)
        setScanMsg('已自动找到服务器安装目录')
      } else {
        setScanMsg(`找到 ${list.length} 个可能的服务器安装目录，请点击选择`)
      }
    } catch (e: any) {
      setScanMsg(e.message)
    }
  }

  const submitAdd = async () => {
    try {
      const servername = (form.servername || '').trim()
      if (!servername) throw new Error('请填写 servername（如 server3）')
      if (!/^[A-Za-z0-9_-]+$/.test(servername)) throw new Error('servername 只能包含字母、数字、下划线、横线')
      if (!form.cachedir || !form.serverDir) throw new Error('请填写存档目录和服务器安装目录')
      const port = Number(form.port) || 16261
      const batName = form.bat || (servername === 'servertest' ? 'StartServer64.bat' : `StartServer64_${servername}.bat`)
      let patched = false
      try {
        const r = await call(window.pz.discover.ensureBat(form.serverDir, batName, form.cachedir, servername))
        patched = !!r.changed
      } catch (e: any) {
        throw new Error('找不到可用的启动脚本（' + batName + '）：' + e.message)
      }
      const created = await call(
        window.pz.profiles.add({
          name: form.name || servername,
          servername,
          cachedir: form.cachedir,
          serverDir: form.serverDir,
          ports: { default: port, udp: port + 1 },
          launch: {
            mode: 'bat',
            bat: batName,
            steam: true,
          },
        })
      )
      setServers((s) => [...s, created])
      setSelectedId(created.id)
      setShowAdd(false)
      setTab('overview')
      showToast(patched ? '服务器已添加（已自动补全启动脚本参数）' : '服务器已添加')
    } catch (e: any) {
      showToast(e.message, 'error')
    }
  }

  const deleteServer = async (srv: any) => {
    if (!window.confirm(`确定从管理器移除“${srv.name}”吗？（不会删除存档文件，只是取消登记）`)) return
    try {
      await call(window.pz.profiles.remove(srv.id))
      const list = await call(window.pz.profiles.list())
      setServers(list)
      setSelectedId(list[0]?.id || null)
      setView('server')
      showToast('已移除服务器（存档文件保留）')
    } catch (e: any) {
      showToast(e.message, 'error')
    }
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-head">
          PZ <span>服务器管理器</span>
        </div>
        <div className="side-list">
          <div className="side-title">服务器</div>
          {servers.map((s) => {
            const st = statusMap[s.id]
            return (
              <div
                key={s.id}
                className={`server-item ${view === 'server' && s.id === selectedId ? 'active' : ''}`}
                onClick={() => {
                  setSelectedId(s.id)
                  setView('server')
                }}
              >
                <div className="name">
                  <span className={`dot ${st?.running ? 'on' : ''}`} />
                  {s.name}
                </div>
                <div className="meta">
                  {s.servername} · {s.ports?.default} · {st?.running ? '运行中' : '已停止'}
                </div>
              </div>
            )
          })}
          {!servers.length && <div className="empty">还没有服务器</div>}
          <button className="btn block" style={{ marginTop: 8 }} onClick={openAdd}>
            ＋ 添加服务器
          </button>
        </div>
        <div className="side-tools">
          <div className="side-title" style={{ padding: '4px 8px' }}>
            工具
          </div>
          <div
            className={`server-item ${view === 'client' ? 'active' : ''}`}
            onClick={() => setView('client')}
          >
            <div className="name">客户端设置</div>
            <div className="meta">Steam 启动选项</div>
          </div>
        </div>
      </aside>

      <main className="main">
        {view === 'client' ? (
          <ClientView onToast={showToast} />
        ) : selected ? (
          <>
            <div className="topbar">
              <div className="srv-title">{selected.name}</div>
              <span className={`badge ${statusMap[selected.id]?.running ? 'on' : 'off'}`}>
                {statusMap[selected.id]?.running
                  ? `运行中 · PID ${statusMap[selected.id]?.pids?.join(', ')}`
                  : '已停止'}
              </span>
              {statusMap[selected.id]?.portOpen && <span className="badge on">端口监听中</span>}
              <span className="spacer" />
              {statusMap[selected.id]?.running ? (
                <>
                  <button className="btn" disabled={busy} onClick={() => doAction(window.pz.server.restart(selected.id), '服务器重启中…')}>
                    重启
                  </button>
                  <button className="btn danger" disabled={busy} onClick={() => doAction(window.pz.server.stop(selected.id), '服务器已停止')}>
                    停止
                  </button>
                </>
              ) : (
                <button className="btn primary" disabled={busy} onClick={() => doAction(window.pz.server.start(selected.id), '服务器启动中…')}>
                  启动
                </button>
              )}
              <button
                className="btn ghost"
                title="打开存档目录"
                onClick={() => window.pz.app.openPath(selected.cachedir).catch((e: any) => showToast(e.message, 'error'))}
              >
                打开目录
              </button>
            </div>
            <div className="tabs">
              {TABS.map((t) => (
                <div key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
                  {t.name}
                </div>
              ))}
            </div>
            <div className="content">
              {tab === 'overview' && (
                <OverviewTab
                  server={selected}
                  status={statusMap[selected.id]}
                  onDelete={() => deleteServer(selected)}
                  onToast={showToast}
                />
              )}
              {tab === 'settings' && <IniTab server={selected} running={!!statusMap[selected.id]?.running} onToast={showToast} />}
              {tab === 'sandbox' && <SandboxTab server={selected} running={!!statusMap[selected.id]?.running} onToast={showToast} />}
              {tab === 'mods' && <ModsTab server={selected} onToast={showToast} />}
              {tab === 'accounts' && <AccountsTab server={selected} running={!!statusMap[selected.id]?.running} onToast={showToast} />}
              {tab === 'saves' && <SavesTab server={selected} running={!!statusMap[selected.id]?.running} onToast={showToast} onServersChanged={loadServers} />}
              {tab === 'logs' && <LogsTab server={selected} />}
            </div>
          </>
        ) : (
          <div className="content">
            <div className="empty">请选择或添加一个服务器</div>
          </div>
        )}
      </main>

      {showAdd && (
        <div className="modal-mask" onClick={() => setShowAdd(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>添加服务器</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              已有服务器存档：点「选择并扫描…」选中包含 <span className="mono">Server</span> 文件夹的缓存目录（例如 D:\PZServer2），会自动识别 servername、端口并匹配启动脚本。
              全新服务器可以手动填写下面各项，或直接点「自动查找」定位安装目录。
            </p>
            <div className="field">
              <label>① 快速导入：已有服务器存档目录（cachedir）</label>
              <div className="row">
                <input type="text" value={form.cachedir} onChange={(e) => setForm({ ...form, cachedir: e.target.value })} placeholder="例如 D:\PZServer2 或 C:\Users\你\Zomboid" />
                <button className="btn" disabled={!form.cachedir} onClick={() => scanCachedirHandler(form.cachedir)}>扫描当前</button>
                <button
                  className="btn primary"
                  onClick={async () => {
                    const r = await window.pz.app.openDirectoryDialog()
                    if (!r.canceled) {
                      setForm((prev: any) => ({ ...prev, cachedir: r.path }))
                      await scanCachedirHandler(r.path)
                    }
                  }}
                >
                  选择并扫描…
                </button>
              </div>
              {scanMsg && <div className="hint" style={{ marginTop: 4 }}>{scanMsg}</div>}
              {candidates.length > 0 && (
                <div style={{ marginTop: 6, maxHeight: 150, overflow: 'auto' }}>
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>servername</th>
                        <th>端口</th>
                        <th>账号库</th>
                        <th>存档</th>
                        <th>大小</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidates.map((c: any) => (
                        <tr key={c.servername + c.cachedir} style={{ cursor: 'pointer' }} onClick={() => applyCandidate(c)}>
                          <td className="mono">{c.servername}</td>
                          <td>{c.defaultPort || '-'}</td>
                          <td>{c.hasDb ? '✓' : '-'}</td>
                          <td>{c.hasSave ? '✓' : '-'}</td>
                          <td>{c.sizeHint || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="field">
              <label>② 服务器安装目录（含 jre64、java\projectzomboid.jar、StartServer64*.bat）</label>
              <div className="row">
                <input type="text" value={form.serverDir} onChange={(e) => setForm({ ...form, serverDir: e.target.value })} />
                <button className="btn" onClick={autoDetectServerDir}>自动查找</button>
                <button
                  className="btn"
                  onClick={async () => {
                    const r = await window.pz.app.openDirectoryDialog()
                    if (!r.canceled) {
                      setForm((prev: any) => ({ ...prev, serverDir: r.path }))
                      await scanBatsFor(r.path, form.cachedir, form.servername)
                    }
                  }}
                >
                  浏览…
                </button>
              </div>
              {installs.length > 1 && (
                <div className="row wrap" style={{ marginTop: 6 }}>
                  {installs.map((it: string) => (
                    <button
                      key={it}
                      className="btn small"
                      onClick={async () => {
                        setForm((prev: any) => ({ ...prev, serverDir: it }))
                        await scanBatsFor(it, form.cachedir, form.servername)
                      }}
                    >
                      {it}
                    </button>
                  ))}
                </div>
              )}
              <button className="btn small" style={{ marginTop: 6 }} onClick={() => scanBatsFor(form.serverDir, form.cachedir, form.servername)}>
                扫描启动脚本
              </button>
              {bats.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  {bats.map((b: any) => (
                    <div key={b.file} className="row" style={{ marginBottom: 2 }}>
                      <input type="radio" checked={form.bat === b.file} onChange={() => setForm((prev: any) => ({ ...prev, bat: b.file }))} />
                      <span className="mono">{b.file}</span>
                      <span className="hint">
                        servername={b.servername} · cachedir={b.cachedir}
                        {b.xmsMB ? ` · ${(b.xmsMB / 1024).toFixed(1)}G/${((b.xmxMB || 0) / 1024).toFixed(1)}G` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="grid2">
              <div className="field">
                <label>显示名称</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如 新服务器" />
              </div>
              <div className="field">
                <label>servername（存档名，不能重复）</label>
                <input type="text" value={form.servername} onChange={(e) => setForm({ ...form, servername: e.target.value })} placeholder="例如 server3" />
              </div>
            </div>
            <div className="grid2">
              <div className="field">
                <label>默认端口（UDP 端口自动 +1）</label>
                <input type="number" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} />
              </div>
              <div className="field">
                <label>启动脚本文件（服务器安装目录下）</label>
                <input type="text" value={form.bat} onChange={(e) => setForm({ ...form, bat: e.target.value })} placeholder="StartServer64_server3.bat" />
                <div className="hint">添加时会自动检查并在需要时补全脚本里的 -cachedir / -servername（原文件自动备份）。</div>
              </div>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="spacer" />
              <button className="btn" onClick={() => setShowAdd(false)}>
                取消
              </button>
              <button className="btn primary" onClick={submitAdd}>
                添加
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className={`toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  )
}

function OverviewTab({ server, status, onDelete, onToast }: any) {
  const [mem, setMem] = useState<any>(null)
  const [xms, setXms] = useState('')
  const [xmx, setXmx] = useState('')
  const [saving, setSaving] = useState(false)

  const loadMem = async () => {
    try {
      const m = await call(window.pz.server.getMemory(server.id))
      setMem(m)
      setXms(m.xmsMB ? String(m.xmsMB / 1024) : '4')
      setXmx(m.xmxMB ? String(m.xmxMB / 1024) : '4')
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    loadMem()
  }, [server.id])

  const saveMem = async () => {
    const xmsMB = Math.round(Number(xms) * 1024)
    const xmxMB = Math.round(Number(xmx) * 1024)
    if (!Number.isFinite(xmsMB) || !Number.isFinite(xmxMB) || xmsMB <= 0 || xmxMB <= 0) {
      onToast('请输入有效的内存大小（GB）', 'error')
      return
    }
    setSaving(true)
    try {
      await call(window.pz.server.setMemory(server.id, xmsMB, xmxMB))
      onToast('内存分配已保存' + (status?.running ? '，重启服务器后生效' : ''))
      await loadMem()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="card">
        <h3>内存分配</h3>
        <div className="row wrap" style={{ alignItems: 'flex-end', gap: 16 }}>
          <div className="field" style={{ marginBottom: 0, width: 200 }}>
            <label>初始内存 -Xms (GB)</label>
            <input type="number" step="0.5" min="0.25" value={xms} onChange={(e) => setXms(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0, width: 200 }}>
            <label>最大内存 -Xmx (GB)</label>
            <input type="number" step="0.5" min="0.25" value={xmx} onChange={(e) => setXmx(e.target.value)} />
          </div>
          <button className="btn primary" onClick={saveMem} disabled={saving || !mem}>
            保存内存设置
          </button>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>
          修改的是启动脚本中的 <span className="mono">-Xms / -Xmx</span> 参数：{mem?.bat || ''}
          {mem && !mem.exists ? '（未找到脚本）' : ''}
          {status?.running ? '。服务器运行中，需重启后生效。' : '。建议 -Xms 与 -Xmx 保持一致以避免卡顿。'}
        </p>
      </div>
      <div className="card">
        <h3>运行状态</h3>
        <div className="kv">
          <div className="k">状态</div>
          <div className="v">{status?.running ? `运行中（PID ${status.pids?.join(', ')}）` : '已停止'}</div>
          <div className="k">默认端口</div>
          <div className="v">
            {server.ports?.default} / UDP {server.ports?.udp} {status?.portOpen ? '（监听中）' : '（未监听）'}
          </div>
          <div className="k">服务器目录</div>
          <div className="v mono">{server.serverDir}</div>
          <div className="k">缓存/存档目录</div>
          <div className="v mono">{server.cachedir}</div>
          <div className="k">启动脚本</div>
          <div className="v mono">{server.launch?.bat}</div>
          <div className="k">服务器日志</div>
          <div className="v mono">
            {status?.logPath} {status?.logSize != null ? `（${fmtSize(status.logSize)}）` : ''}
          </div>
        </div>
      </div>
      <div className="card">
        <h3>快捷操作</h3>
        <div className="row wrap">
          <button className="btn" onClick={() => window.pz.app.openPath(server.cachedir)}>
            打开存档目录
          </button>
          <button className="btn" onClick={() => window.pz.app.openPath(server.serverDir)}>
            打开服务器安装目录
          </button>
          <button
            className="btn"
            onClick={() => window.pz.app.openPath(server.cachedir + '\\Server')}
          >
            打开配置目录
          </button>
        </div>
      </div>
      <div className="card">
        <h3>服务器档案</h3>
        <p className="hint">
          从管理器移除只会取消登记，不会删除存档文件。若要在别的目录保存新存档，请到“添加服务器”里指定不同的缓存目录。
        </p>
        <button className="btn danger" onClick={onDelete}>
          从管理器移除这个服务器
        </button>
      </div>
    </>
  )
}

function IniTab({ server, running, onToast }: any) {
  const [data, setData] = useState<any>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      const d = await call(window.pz.ini.read(server.id))
      setData(d)
      setEdits({})
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    load()
  }, [server.id])

  const getVal = (item: any) => (item.key in edits ? edits[item.key] : item.value)
  const setVal = (key: string, value: string) => setEdits((e) => ({ ...e, [key]: value }))

  const save = async () => {
    if (!Object.keys(edits).length) {
      onToast('没有修改')
      return
    }
    setSaving(true)
    try {
      await call(window.pz.ini.write(server.id, edits))
      onToast('配置已保存（原文件已自动备份）')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!data) return <div className="empty">读取配置中…</div>
  if (!data.exists) return <div className="empty">找不到配置文件：{data.file}</div>

  return (
    <>
      <div className="card">
        <div className="row">
          <div>
            <h3 style={{ margin: 0 }}>服务器设置</h3>
            <div className="hint mono">{data.file}</div>
          </div>
          <span className="spacer" />
          {running && <span className="tag warn">服务器运行中，修改设置建议先停止服务器</span>}
          <button className="btn" onClick={load} disabled={saving}>
            重新读取
          </button>
          <button className="btn primary" onClick={save} disabled={saving || running}>
            保存修改{Object.keys(edits).length ? `（${Object.keys(edits).length}）` : ''}
          </button>
        </div>
      </div>
      {data.groups.map((g: any) => {
        if (!g.items.length) return null
        return (
          <div className="card ini-group" key={g.id}>
            <h4>{g.name}</h4>
            {g.items.map((item: any) => (
              <IniRow
                key={item.key}
                item={item}
                value={getVal(item)}
                changed={item.key in edits}
                onChange={(v) => setVal(item.key, v)}
              />
            ))}
          </div>
        )
      })}
    </>
  )
}

function IniRow({ item, value, changed, onChange }: any) {
  const long = ['Mods', 'WorkshopItems', 'ServerWelcomeMessage', 'PublicDescription', 'ClientCommandFilter'].includes(item.key)
  const current = item.present ? value : value
  if (!item.present && !changed) {
    // 未在文件中的键：只展示一个可添加的占位，避免误以为丢失
  }
  return (
    <div className={`ini-row ${changed ? 'changed' : ''}`}>
      <div className="lbl">
        <div>{item.label}</div>
        <div className="tip-code">{item.key}</div>
        {item.tooltip && <div className="tip">{item.tooltip}</div>}
      </div>
      <div className="val">
        {item.type === 'bool' ? (
          <select value={current === '' ? 'false' : current} onChange={(e) => onChange(e.target.value)}>
            <option value="true">true（开）</option>
            <option value="false">false（关）</option>
          </select>
        ) : item.type === 'anticheat' ? (
          <select value={current === '' ? '4' : current} onChange={(e) => onChange(e.target.value)}>
            <option value="1">1 - 封禁</option>
            <option value="2">2 - 踢出</option>
            <option value="3">3 - 仅记录</option>
            <option value="4">4 - 关闭</option>
          </select>
        ) : long ? (
          <textarea value={current} onChange={(e) => onChange(e.target.value)} rows={3} />
        ) : (
          <input
            type={item.type === 'number' ? 'number' : 'text'}
            value={current}
            onChange={(e) => onChange(e.target.value)}
            placeholder={item.present ? '' : '（文件中未设置）'}
          />
        )}
      </div>
    </div>
  )
}

function SandboxTab({ server, running, onToast }: any) {
  const [data, setData] = useState<any>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try {
      setData(await call(window.pz.sandbox.read(server.id)))
      setEdits({})
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    load()
  }, [server.id])

  const current = (item: any) => (item.key in edits ? edits[item.key] : item.value)

  const save = async () => {
    if (!Object.keys(edits).length) {
      onToast('没有修改')
      return
    }
    setSaving(true)
    try {
      await call(window.pz.sandbox.write(server.id, edits))
      onToast('沙盒设置已保存（原文件已自动备份）')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!data) return <div className="empty">读取沙盒设置中…</div>
  if (!data.exists) return <div className="empty">找不到沙盒配置文件：{data.file}</div>

  return (
    <>
      <div className="card">
        <div className="row">
          <div>
            <h3 style={{ margin: 0 }}>沙盒设置</h3>
            <div className="hint mono">{data.file}</div>
          </div>
          <span className="spacer" />
          {running && <span className="tag warn">服务器运行中，修改设置建议先停止服务器</span>}
          <button className="btn" onClick={load} disabled={saving}>
            重新读取
          </button>
          <button className="btn primary" onClick={save} disabled={saving || running}>
            保存修改{Object.keys(edits).length ? `（${Object.keys(edits).length}）` : ''}
          </button>
        </div>
      </div>
      {data.groups.map((g: any) => {
        if (!g.items.length) return null
        return (
          <div className="card ini-group" key={g.id}>
            <h4>{g.name}</h4>
            {g.items.map((item: any) => (
              <div className={`ini-row ${item.key in edits ? 'changed' : ''}`} key={item.key}>
                <div className="lbl">
                  <div>{item.label}</div>
                  <div className="tip-code">{item.key}</div>
                </div>
                <div className="val">
                  {item.type === 'bool' ? (
                    <select value={current(item) === 'true' ? 'true' : 'false'} onChange={(e) => setEdits((s) => ({ ...s, [item.key]: e.target.value }))}>
                      <option value="true">true（开）</option>
                      <option value="false">false（关）</option>
                    </select>
                  ) : (
                    <input
                      type={item.type === 'number' ? 'number' : 'text'}
                      value={current(item)}
                      onChange={(e) => setEdits((s) => ({ ...s, [item.key]: e.target.value }))}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      })}
    </>
  )
}

function ModsTab({ server, onToast }: any) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const load = async () => {
    setLoading(true)
    try {
      setData(await call(window.pz.mods.analyze(server.id)))
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [server.id])

  const removeMissing = async () => {
    if (!window.confirm('将从 Mods= 和 WorkshopItems= 中移除本机工坊目录里不存在的工坊物品及其 Mod，确定吗？')) return
    try {
      await call(window.pz.mods.removeMissing(server.id))
      onToast('已移除缺失的工坊物品和对应 Mod')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  if (!data) return <div className="empty">分析模组中…</div>
  return (
    <>
      <div className="card">
        <div className="row">
          <h3 style={{ margin: 0 }}>模组列表</h3>
          <span className="tag">Mods {data.modItems.length}</span>
          <span className="tag">工坊 {data.wsItems.length}</span>
          <span className="spacer" />
          <button className="btn" onClick={load} disabled={loading}>
            重新扫描
          </button>
          <button className="btn danger" onClick={removeMissing} disabled={!data.wsItems.some((w: any) => !w.known)}>
            移除缺失工坊物品
          </button>
        </div>
        {data.warnings.length > 0 ? (
          <ul className="warn-list" style={{ marginTop: 12 }}>
            {data.warnings.map((w: string, i: number) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        ) : (
          <div className="hint" style={{ marginTop: 10 }}>
            未发现缺失或依赖问题。
          </div>
        )}
      </div>
      <div className="card">
        <h3>Mods（加载顺序）</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>Mod ID</th>
              <th>名称</th>
              <th>工坊 ID</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {data.modItems.map((m: any, i: number) => (
              <tr key={m.modId}>
                <td>{i + 1}</td>
                <td className="mono">{m.modId}</td>
                <td>{m.name || '-'}</td>
                <td className="mono">{m.workshopId || '-'}</td>
                <td>{m.known ? <span className="tag ok">已加载</span> : <span className="tag bad">本机未找到</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h3>WorkshopItems（工坊物品）</h3>
        <table className="tbl">
          <thead>
            <tr>
              <th>工坊 ID</th>
              <th>包含的 Mod</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {data.wsItems.map((w: any) => (
              <tr key={w.workshopId}>
                <td className="mono">{w.workshopId}</td>
                <td>{w.name || '-'}</td>
                <td>{w.known ? <span className="tag ok">存在</span> : <span className="tag bad">缺失</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function AccountsTab({ server, running, onToast }: any) {
  const [data, setData] = useState<any>(null)
  const [addForm, setAddForm] = useState({ username: '', password: '', role: 2, steamid: '' })
  const [resetTarget, setResetTarget] = useState<any>(null)
  const [newPassword, setNewPassword] = useState('')

  const load = async () => {
    try {
      setData(await call(window.pz.accounts.list(server.id)))
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    load()
  }, [server.id])

  const add = async () => {
    try {
      await call(window.pz.accounts.add(server.id, addForm))
      onToast('账号已添加')
      setAddForm({ username: '', password: '', role: 2, steamid: '' })
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const changeRole = async (acc: any, role: number) => {
    try {
      await call(window.pz.accounts.update(server.id, acc.id, { role }))
      onToast('角色已修改')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const resetPw = async () => {
    try {
      await call(window.pz.accounts.update(server.id, resetTarget.id, { password: newPassword }))
      onToast('密码已重置')
      setResetTarget(null)
      setNewPassword('')
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const resetDefault = async (acc: any) => {
    if (!window.confirm(`确定将账号“${acc.username}”的密码重置为默认密码 123456 吗？`)) return
    try {
      await call(window.pz.accounts.resetDefault(server.id, acc.id))
      onToast(`账号 ${acc.username} 的密码已重置为默认密码 123456`)
      if (resetTarget && resetTarget.id === acc.id) {
        setResetTarget(null)
        setNewPassword('')
      }
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const resetAllDefault = async () => {
    if (!window.confirm('确定将全部账号（包括 admin）的密码都重置为默认密码 123456 吗？')) return
    try {
      const r = await call(window.pz.accounts.resetAllDefault(server.id))
      onToast(`已将 ${r.count} 个账号的密码重置为默认密码 123456`)
      setResetTarget(null)
      setNewPassword('')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const remove = async (acc: any) => {
    if (!window.confirm(`确定删除账号“${acc.username}”吗？`)) return
    try {
      await call(window.pz.accounts.remove(server.id, acc.id))
      onToast('账号已删除')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const wipe = async () => {
    if (!window.confirm('确定清空所有非管理员账号吗？（admin 和管理员角色会保留）')) return
    try {
      await call(window.pz.accounts.wipe(server.id))
      onToast('已清空玩家账号')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  if (!data) return <div className="empty">读取账号中…</div>
  return (
    <>
      {running && (
        <div className="card" style={{ borderColor: '#6b5a22' }}>
          <span className="tag warn">服务器正在运行</span>
          <span className="hint" style={{ marginLeft: 8 }}>
            运行中修改账号可能被服务器内存中的旧数据覆盖，建议先停止服务器再操作。
          </span>
        </div>
      )}
      <div className="card">
        <div className="row">
          <h3 style={{ margin: 0 }}>账号列表（{data.accounts.length}）</h3>
          <span className="spacer" />
          <button className="btn" onClick={load}>
            刷新
          </button>
          <button className="btn" onClick={resetAllDefault}>
            全部重置为默认密码(123456)
          </button>
          <button className="btn danger" onClick={wipe}>
            清空玩家账号（保留 admin）
          </button>
        </div>
        <table className="tbl" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>用户名</th>
              <th>角色</th>
              <th>SteamID</th>
              <th>最后登录</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {data.accounts.map((a: any) => (
              <tr key={a.id}>
                <td>
                  {a.username} {a.isAdmin && <span className="tag ok">管理员</span>}
                </td>
                <td>
                  <select value={a.role} onChange={(e) => changeRole(a, Number(e.target.value))}>
                    {data.roles.map((r: any) => (
                      <option key={r.id} value={r.id}>
                        {r.id} - {r.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="mono">{a.steamid || '-'}</td>
                <td>{a.lastConnection || '-'}</td>
                <td>
                  <button className="btn small" onClick={() => { setResetTarget(a); setNewPassword('') }}>
                    查看/修改密码
                  </button>{' '}
                  <button className="btn small" onClick={() => resetDefault(a)}>
                    重置默认密码
                  </button>{' '}
                  <button className="btn small danger" onClick={() => remove(a)}>
                    删除
                  </button>
                </td>
              </tr>
            ))}
            {!data.accounts.length && (
              <tr>
                <td colSpan={5} className="empty">
                  没有账号
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>新增账号</h3>
        <div className="grid2">
          <div className="field">
            <label>用户名</label>
            <input type="text" value={addForm.username} onChange={(e) => setAddForm({ ...addForm, username: e.target.value })} />
          </div>
          <div className="field">
            <label>密码</label>
            <input type="password" value={addForm.password} onChange={(e) => setAddForm({ ...addForm, password: e.target.value })} />
          </div>
          <div className="field">
            <label>角色</label>
            <select value={addForm.role} onChange={(e) => setAddForm({ ...addForm, role: Number(e.target.value) })}>
              {data.roles.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.id} - {r.name}（{r.description}）
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>SteamID（可留空）</label>
            <input type="text" value={addForm.steamid} onChange={(e) => setAddForm({ ...addForm, steamid: e.target.value })} />
          </div>
        </div>
        <button className="btn primary" onClick={add} disabled={running}>
          添加账号
        </button>
        {running && <span className="hint" style={{ marginLeft: 10 }}>停止服务器后才能写入账号</span>}
      </div>

      {resetTarget && (
        <div className="modal-mask" onClick={() => setResetTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>账号密码：{resetTarget.username}</h3>
            <div className="field">
              <label>当前密码（bcrypt 哈希，不可逆；游戏内校验用，只能重置不能还原明文）</label>
              <textarea readOnly value={resetTarget.passwordHash || '（未设置密码）'} rows={3} className="mono" />
              <div className="row" style={{ marginTop: 6 }}>
                <button
                  className="btn small"
                  onClick={() => {
                    if (resetTarget.passwordHash) {
                      navigator.clipboard.writeText(resetTarget.passwordHash)
                      onToast('密码哈希已复制')
                    }
                  }}
                  disabled={!resetTarget.passwordHash}
                >
                  复制哈希
                </button>
              </div>
            </div>
            <div className="field">
              <label>设置新密码</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoFocus />
            </div>
            <div className="row">
              <button className="btn" onClick={() => resetDefault(resetTarget)}>
                设为默认密码(123456)
              </button>
              <span className="spacer" />
              <button className="btn" onClick={() => setResetTarget(null)}>
                取消
              </button>
              <button className="btn primary" onClick={resetPw} disabled={!newPassword}>
                修改密码
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function SavesTab({ server, running, onToast, onServersChanged }: any) {
  const [list, setList] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  const [newDir, setNewDir] = useState('')
  const [moving, setMoving] = useState(false)
  const [progress, setProgress] = useState<any>(null)
  const refreshedRef = useRef(false)
  const isShared = /\\Zomboid$/i.test(server.cachedir)
  useEffect(() => {
    const unsub = window.pz.server.onMoveProgress((p: any) => {
      setProgress(p)
      if (!refreshedRef.current && (p.phase === 'copied' || p.phase === 'delete')) {
        refreshedRef.current = true
        if (onServersChanged) onServersChanged()
      }
    })
    return () => { if (typeof unsub === 'function') unsub() }
  }, [])
  const load = async () => {
    try {
      setList(await call(window.pz.backup.list(server.id)))
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    load()
  }, [server.id])

  const moveDir = async () => {
    if (!newDir.trim()) {
      onToast('请先选择新的存档目录', 'error')
      return
    }
    if (running) {
      onToast('请先停止服务器再移动存档目录', 'error')
      return
    }
    if (!window.confirm(`确定把“${server.name}”的整个缓存/存档目录从\n${server.cachedir}\n移动到\n${newDir}\n吗？\n\n旧目录中的所有内容（Server 配置、db 账号、Saves 存档、Logs、backups 等）都会移动到新目录，启动脚本里的 -cachedir 也会同步更新。`)) return
    setMoving(true)
    setProgress(null)
    refreshedRef.current = false
    try {
      const r = await call(window.pz.server.moveCachedir(server.id, newDir.trim()))
      onToast(`已移动存档目录到 ${r.newCachedir}${r.batUpdated ? '（启动脚本已更新）' : ''}`)
      setNewDir('')
      if (onServersChanged) await onServersChanged()
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setMoving(false)
      setProgress(null)
    }
  }

  const create = async () => {
    if (running) {
      if (!window.confirm('服务器正在运行，备份进行中可能有写入中的文件。仍然继续吗？')) return
    }
    setBusy(true)
    try {
      const r = await call(window.pz.backup.create(server.id))
      onToast(`备份已创建：${r.name}（${fmtSize(r.size)}）`)
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const restore = async (b: any) => {
    if (running) {
      onToast('请先停止服务器再恢复备份', 'error')
      return
    }
    if (!window.confirm(`确定恢复备份 ${b.name} 吗？当前 Server、db、存档将被覆盖（会先自动备份当前 db/ini）`)) return
    setBusy(true)
    try {
      await call(window.pz.backup.restore(server.id, b.name))
      onToast('备份已恢复')
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="card">
        <h3>移动存档目录</h3>
        <p className="hint">
          把当前缓存/存档目录移动到新位置，并更新服务器档案与启动脚本中的 -cachedir。需要先停止服务器。
          {isShared
            ? ' 检测到这是与客户端共用的默认目录（C:\\Users\\...\\Zomboid）：只会移动服务器数据（Server、db、Saves/Multiplayer/<servername>、Logs、backups 等），客户端自己的配置、mods、单机存档和 Viewpoint 缓存会保留在原处。'
            : ' 该目录下全部内容都会被移动。'}
        </p>
        <div className="row" style={{ marginTop: 8 }}>
          <input
            type="text"
            value={newDir}
            onChange={(e) => setNewDir(e.target.value)}
            placeholder="选择新的存档目录，例如 D:\\PZServer2_new"
            style={{ flex: 1 }}
          />
          <button
            className="btn"
            onClick={async () => {
              const r = await window.pz.app.openDirectoryDialog()
              if (!r.canceled) setNewDir(r.path)
            }}
            disabled={moving}
          >
            选择目录…
          </button>
          <button className="btn primary" onClick={moveDir} disabled={moving || running || !newDir.trim()}>
            {moving ? '移动中…' : '移动到这里'}
          </button>
        </div>
        {running && <div className="hint" style={{ marginTop: 6, color: 'var(--yellow)' }}>服务器正在运行，请先停止后再移动。</div>}
        {moving && (
          <div style={{ marginTop: 10 }}>
            <div style={{ height: 8, background: '#0f141b', borderRadius: 4, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${progress?.percent ?? 0}%`,
                  background: 'var(--accent)',
                  transition: 'width 0.2s',
                }}
              />
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              {progress
                ? progress.phase === 'copied'
                  ? '复制完成，服务器已指向新目录；正在清理旧目录…'
                  : progress.phase === 'delete'
                    ? `正在清理旧目录（${progress.current || ''}）… 文件很多时可能需要几分钟 ${progress.percent}%`
                    : `正在复制文件 ${progress.percent}% · ${fmtSize(progress.done)} / ${fmtSize(progress.total)} · ${progress.current || ''}`
                : '准备移动…'}
            </div>
          </div>
        )}
      </div>
      <div className="card">
        <h3>存档位置</h3>
        <div className="kv">
          <div className="k">缓存/存档目录</div>
          <div className="v mono">{server.cachedir}</div>
          <div className="k">存档目录</div>
          <div className="v mono">
            {server.cachedir}\Saves\Multiplayer\{server.servername}
          </div>
          <div className="k">账号数据库</div>
          <div className="v mono">
            {server.cachedir}\db\{server.servername}.db
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => window.pz.app.openPath(server.cachedir)}>
            打开存档目录
          </button>
          <button className="btn" onClick={() => window.pz.app.openPath(server.cachedir + '\\Saves\\Multiplayer\\' + server.servername)}>
            打开角色存档
          </button>
          <span className="hint">要修改存档位置，请在服务器列表移除后重新添加并指定新的缓存目录。</span>
        </div>
      </div>
      <div className="card">
        <div className="row">
          <h3 style={{ margin: 0 }}>备份</h3>
          <span className="spacer" />
          <button className="btn primary" onClick={create} disabled={busy}>
            立即备份（Server + db + 存档）
          </button>
        </div>
        <p className="hint">备份保存在 {server.cachedir}\backups\manager\，压缩包内含 Server、db 和本服存档。</p>
        <table className="tbl" style={{ marginTop: 10 }}>
          <thead>
            <tr>
              <th>文件</th>
              <th>大小</th>
              <th>时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.name}>
                <td className="mono">{b.name}</td>
                <td>{fmtSize(b.size)}</td>
                <td>{fmtTime(b.time)}</td>
                <td>
                  <button className="btn small" onClick={() => restore(b)} disabled={busy}>
                    恢复
                  </button>
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={4} className="empty">
                  还没有备份
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

function LogsTab({ server }: any) {
  const [text, setText] = useState('')
  const [paused, setPaused] = useState(false)
  const [lines, setLines] = useState(200)
  const boxRef = useRef<HTMLDivElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    let timer: number | undefined
    const fetchLog = async () => {
      if (pausedRef.current) return
      try {
        const r = await window.pz.server.log(server.id, lines)
        if (r.ok) setText(r.data.text || '')
      } catch (e) {}
    }
    fetchLog()
    timer = window.setInterval(fetchLog, 2000)
    return () => window.clearInterval(timer)
  }, [server.id, lines])

  useEffect(() => {
    if (!paused && boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight
    }
  }, [text, paused])

  const colored = useMemo(() => {
    return text.split('\n').map((line, i) => {
      let cls = ''
      if (/^ERROR|Exception|Error:/i.test(line) || /ERROR:/.test(line)) cls = 'err'
      else if (/^WARN|WARN :/i.test(line)) cls = 'warn'
      else if (/SERVER STARTED|loaded|successfully/i.test(line)) cls = 'ok'
      else if (/^LOG\s*:\s*Lua/.test(line)) cls = 'lua'
      return (
        <div key={i} className={cls}>
          {line || ' '}
        </div>
      )
    })
  }, [text])

  return (
    <>
      <div className="card">
        <div className="row">
          <h3 style={{ margin: 0 }}>服务器日志 server-console.txt</h3>
          <span className="spacer" />
          <select value={lines} onChange={(e) => setLines(Number(e.target.value))} style={{ width: 120 }}>
            <option value={100}>最后 100 行</option>
            <option value={200}>最后 200 行</option>
            <option value={500}>最后 500 行</option>
            <option value={1000}>最后 1000 行</option>
          </select>
          <button className="btn" onClick={() => setPaused((p) => !p)}>
            {paused ? '继续跟踪' : '暂停跟踪'}
          </button>
        </div>
      </div>
      <div className="logbox" ref={boxRef}>
        {colored.length ? colored : <span className="hint">日志为空或文件不存在</span>}
      </div>
    </>
  )
}

function ClientView({ onToast }: any) {
  const [opt, setOpt] = useState('')
  const [file, setFile] = useState('')
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = async () => {
    try {
      const r = await call(window.pz.client.get())
      setOpt(r.options || '')
      setFile(r.file || '')
      setLoaded(true)
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }
  useEffect(() => {
    load()
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      await call(window.pz.client.set(opt))
      onToast('启动选项已保存（需要完全退出并重启游戏才生效；修改时请先关闭 Steam，否则可能被覆盖）')
      await load()
    } catch (e: any) {
      onToast(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="content">
      <div className="card">
        <h3>客户端 Steam 启动选项（Project Zomboid）</h3>
        <p className="hint mono">{file}</p>
        <div className="field">
          <label>LaunchOptions</label>
          <textarea value={opt} onChange={(e) => setOpt(e.target.value)} rows={4} className="mono" />
        </div>
        <p className="hint">
          示例：<span className="mono">-agentlib:zbNative=policy=allow-all -Xms4g -Xmx8g -Djava.io.tmpdir=F:\PZTemp --</span>
          <br />
          修改前请完全退出 Steam（否则 Steam 退出时会覆盖配置文件）。
        </p>
        <div className="row">
          <span className="spacer" />
          <button className="btn" onClick={load} disabled={saving || !loaded}>
            重新读取
          </button>
          <button className="btn primary" onClick={save} disabled={saving}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
