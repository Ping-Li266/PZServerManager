# PZ 服务器管理器

Project Zomboid 专用服务器管理桌面工具（Electron + React + TypeScript）。

## 功能

- **服务器管理**：添加 / 移除服务器，启动 / 停止 / 重启，状态与端口检测，日志实时查看。
- **存档读取/快速导入**：在「添加服务器」中选择已有服务器存档目录（cachedir，含 `Server` 文件夹）即可自动扫描出 servername、端口、账号库和存档；自动查找服务器安装目录并匹配对应的 `StartServer64*.bat`，需要时自动补全脚本里的 `-cachedir` / `-servername`。
- **内存分配**：在服务器「概览」页设置 Java 堆内存（`-Xms` / `-Xmx`，单位 GB），自动写入启动脚本对应参数。
- **服务器设置**：按分类编辑 `server.ini`（基础、网络、玩法、反作弊、模组等），带中文说明，保存前自动备份，保留原有注释与顺序。
- **沙盒设置**：编辑 `<servername>_SandboxVars.lua`（世界时间、僵尸、物资、角色、车辆等），中文标签。
- **模组检查**：读取 `Mods=` 与 `WorkshopItems=`，扫描本机工坊目录，提示缺失物品/依赖，一键移除已失效工坊物品。
- **账号管理**：查看 `whitelist` 账号、新增账号（bcrypt 密码）、修改角色、查看/修改密码、**重置为默认密码 123456**（单个账号或全部账号）、删除账号、清空玩家账号（保留 admin），操作前自动备份数据库。
- **存档/备份**：显示存档路径，一键备份 Server + db + 存档为 zip，支持列表查看与恢复。
- **客户端设置**：编辑 Project Zomboid 的 Steam 启动选项（如 `-Xms4g -Xmx8g`、ZombieBuddy 参数）。

## 目录

- `electron/main.js` 主进程与 IPC
- `electron/preload.js` API 桥接
- `electron/lib/` 业务模块（profiles / ini / sandbox / accounts / server / mods / backup / client）
- `src/` React 界面
- `dist/` 前端构建产物（由 `npm run build` 生成，不提交）

## 开发与运行

要求：Node.js 18+。

```bat
npm install
npm run build
npm start
```

开发模式（热更新）：

```bat
npm run dev
:: 另开一个窗口
set VITE_DEV_SERVER_URL=http://localhost:5173
npx electron .
```

打包为单个 exe（输出到 `release/PZServerManager.exe`）：

```bat
npm run dist
```

## 使用注意

- 修改服务器 INI / 沙盒 / 账号 / 恢复备份前，请先**停止服务器**（游戏服务器启动时会重写配置文件，运行中修改可能丢失）。
- 所有写操作会自动在目标文件旁生成 `.bak-时间戳` 备份。
- 移除服务器只是取消登记，不删除任何存档文件。
- 修改 Steam 启动选项前请先退出 Steam，否则退出时可能覆盖配置；也可以直接使用管理器里的“客户端设置”页面。
- 服务器进程通过命令行 `-cachedir` + `-servername` 精确匹配，不会误杀其他 Java 进程。
- 首次运行会自动导入本机现有的两个服务器（`servertest` 与 `server2`），配置保存在 `%APPDATA%\pz-server-manager\profiles.json`。

## 数据位置

- 服务器档案：`%APPDATA%\pz-server-manager\profiles.json`
- 存档/配置：各服务器自己的 cachedir（例如 `D:\PZServer2`）
- 备份：`<cachedir>\backups\manager\`
