# Multica Custom Daemon 运维手册

本文档用于维护运行在远端 Agent 节点上的 Multica custom CLI/daemon。当前默认节点是 SSH 别名 `mh`，自托管服务地址是 `https://mul.manidudu.com`。

## 组件关系

- Desktop/Web 把 Issue 交互指令发送给自托管 Backend。
- Backend 把指令放入任务的 `interaction_prompt` 字段。
- 远端 Multica daemon 领取任务，复用同一 `(Issue, Agent)` 的工作目录和 provider session，并把 `interaction_prompt` 转换成 Codex、Claude 等 Agent CLI 的下一轮输入。
- Codex/Claude CLI 本身不需要 custom 修改；必须 custom 的是负责协议适配和进程管理的 Multica CLI/daemon。

因此，交互模式上线或升级时，Backend 和远端 daemon 必须来自兼容的源码版本。只更新 Desktop/Backend 而保留官方 daemon，会导致 `interaction_prompt` 被旧 Go JSON 结构忽略，任务可能退化为普通 Issue assignment。

## 文件与约定

远端 `mh`：

| 路径 | 用途 |
| --- | --- |
| `~/.local/bin/multica-custome` | custom CLI 和 daemon 二进制 |
| `~/.local/bin/multica` | 指向 `multica-custome` 的命令入口 |
| `/opt/homebrew/bin/multica` | Homebrew 官方版，保留用于紧急回滚 |
| `~/.multica/config.json` | server、workspace 和 token 配置；不得复制到日志或文档 |
| `~/.multica/daemon.log` | daemon 结构化日志 |
| `~/.multica/custom-daemon-backups/` | 每次覆盖前保存的旧 custom 二进制 |

仓库：

| 路径 | 用途 |
| --- | --- |
| `ops/scripts/deploy-custom-daemon.sh` | 按远端架构构建、上传、配置并重启 |
| `ops/scripts/verify-custom-daemon.sh` | 验证版本、地址、daemon 和 WebSocket |

## 首次部署或升级

在仓库根目录执行：

```bash
ops/scripts/deploy-custom-daemon.sh mh
ops/scripts/verify-custom-daemon.sh mh
```

脚本会完成以下操作：

1. 通过 SSH 检测远端操作系统和 CPU 架构。
2. 从当前工作区源码构建 `CGO_ENABLED=0` 的 CLI，并注入 `custome` 版本号、commit 和构建时间；`server/` 有未提交改动时版本号会带 `.dirty`。
3. 上传后核对 SHA-256。
4. 备份已有 custom 二进制并原子替换。
5. 创建 `~/.local/bin/multica -> multica-custome`。
6. 保留既有登录 token 和 workspace，只固定 `server_url`、`app_url`。
7. 使用 custom 二进制执行 `daemon restart --no-auto-update`。

默认地址都是 `https://mul.manidudu.com`。部署到其他环境时使用环境变量覆盖：

```bash
MULTICA_SERVER_URL=https://test.example.com \
MULTICA_APP_URL=https://test.example.com \
ops/scripts/deploy-custom-daemon.sh other-ssh-alias
```

如需指定版本标签，可设置 `CUSTOM_VERSION`。版本必须保留 `-custome.` 标记，否则验证脚本会拒绝：

```bash
CUSTOM_VERSION=0.4.3-custome.manual.1 \
ops/scripts/deploy-custom-daemon.sh mh
```

## 日常检查

一键检查：

```bash
ops/scripts/verify-custom-daemon.sh mh
```

人工检查：

```bash
ssh mh '~/.local/bin/multica-custome --version'
ssh mh '~/.local/bin/multica-custome daemon status'
ssh mh '~/.local/bin/multica-custome daemon logs -n 100'
```

健康状态应满足：

- 版本首行包含 `-custome.`。
- `server_url` 是 `https://mul.manidudu.com`。
- daemon 状态是 `running`。
- 日志出现 `authenticated`、`registered runtime` 和 `task wakeup websocket connected`。
- Codex runtime 出现在注册日志中。

## 回滚

先查看备份：

```bash
ssh mh 'ls -lt ~/.multica/custom-daemon-backups/'
```

回滚到上一版 custom 时，把选定备份复制回安装路径，再重启：

```bash
ssh mh 'cp ~/.multica/custom-daemon-backups/multica-custome.<timestamp> ~/.local/bin/multica-custome && chmod 755 ~/.local/bin/multica-custome && ~/.local/bin/multica-custome daemon restart --no-auto-update'
```

紧急回滚到 Homebrew 官方 daemon：

```bash
ssh mh '~/.local/bin/multica-custome daemon stop'
ssh mh '/opt/homebrew/bin/multica daemon start --no-auto-update'
```

官方 daemon 不支持当前 Issue 交互协议。紧急回滚后应暂时停止使用交互模式，或同步把 Backend 回滚到兼容版本。

## 常见故障

### `Failed to send instruction`

按顺序检查：

1. `https://mul.manidudu.com/healthz` 是否正常。
2. Desktop 是否使用 `~/.multica/desktop.json` 指向自托管地址。
3. 当前用户是否有调用该 Agent 的权限。
4. `verify-custom-daemon.sh` 是否通过。
5. daemon 日志是否包含任务领取、Agent 启动或 provider 错误。

### daemon 仍显示官方版本

必须用绝对路径重启：

```bash
ssh mh '~/.local/bin/multica-custome daemon restart --no-auto-update'
```

`daemon start/restart` 会让后台子进程复用当前 CLI 自身的可执行文件。因此用 `/opt/homebrew/bin/multica` 重启会重新启动官方 daemon。

### shell 中 `multica` 仍解析到 Homebrew

检查登录 shell 的 PATH：

```bash
ssh -t mh 'zsh -lic "command -v multica"'
```

确保 `~/.zshrc` 中有以下配置，并位于 Homebrew PATH 设置之后：

```bash
export PATH="$HOME/.local/bin:$PATH"
```

运维命令始终使用 `~/.local/bin/multica-custome` 的绝对路径，不依赖 PATH。

### OpenCode 未注册

这通常是 OpenCode 自身的 Node/version-manager PATH 问题，与 custom daemon 协议无关。Codex、Claude 或 Hermes 已注册时，交互模式仍可使用对应 Agent。查看 daemon 日志中的 `detect version` 错误后再修复远端 Node 环境。

## 安全注意事项

- 不要输出、提交或复制 `~/.multica/config.json`，其中包含长期 token。
- 不要执行 custom CLI 的 `multica update`；它会从官方 GitHub Release 下载并可能覆盖 custom 版本。
- self-host daemon 始终使用 `--no-auto-update` 启动。
- 部署前确认当前源码与 Backend 部署源码兼容，并保留上一版二进制用于回滚。
- 若 token 出现在非受信日志、终端录屏或工单中，应重新执行 self-host 登录以轮换 token。
