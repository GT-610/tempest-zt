# Tempest-ZT

Tempest-ZT 是一个面向独立安装 ZeroTier 控制器的自托管 Web 控制台，提供初始化、用户账户、网络与成员管理、网络设置，以及控制器网络导入等能力。

Tempest-ZT 在更名前的名称是 **Tairitsu**。更名涉及镜像、二进制、会话 Cookie、日志文件和默认数据库文件名；已有数据目录、配置文件以及已保存的控制器 token 都可以继续使用。镜像目前同时以新旧两个名称发布，仍拉取旧名称的部署在过渡期内会继续收到更新。[运行维护说明](../docs/OPERATIONS.md#upgrading-from-tairitsu) 列出了新旧名称对照。

## 功能

- 设置向导：控制器连接、SQLite、初始管理员创建
- 用户能力：注册、登录、修改密码、会话管理、管理员转让、管理员创建用户、重置密码、删除用户
- 网络创建、详情查看，以及成员授权 / 拒绝 / 移除
- IPv4、IPv6、Managed Routes、DNS、多播设置
- 导入尚未被 Tempest-ZT 接管的控制器网络
- 实验性的 `Planet` 生成功能

## 界面预览

截图来自一次性测试控制器，数据均为演示数据。

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="../assets/screenshots/zh-CN/networks.png" alt="网络管理：自有网络与共享网络" width="100%">
      <sub><b>网络列表</b><br>自有与共享网络，展示网络角色和成员统计。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="../assets/screenshots/zh-CN/network-devices.png" alt="网络设备与成员授权" width="100%">
      <sub><b>设备管理</b><br>审批与授权成员，分配托管 IP，处理待授权设备。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="../assets/screenshots/zh-CN/network-settings.png" alt="IPv4、IPv6、托管路由、DNS 与多播设置" width="100%">
      <sub><b>网络设置</b><br>IPv4 / IPv6 地址分配、托管路由、DNS 与多播。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="../assets/screenshots/zh-CN/users.png" alt="用户管理与管理员转让" width="100%">
      <sub><b>用户管理</b><br>账户、一次性密码与管理员转让。</sub>
    </td>
  </tr>
</table>

## 安装

前置条件：

- Tempest-ZT 可访问的 ZeroTier 控制器
- 控制器 token 文件访问权限
- 一个持久化的 Tempest-ZT 数据目录
- Docker 或 Podman 等容器运行时

**已有部署升级**：保留原有数据目录和挂载方式，已初始化的实例无需重新设置。

全新安装时，仅允许必要的来源访问 ZeroTier 管理 API。例如，若控制器看到的 Tempest-ZT 来源是专用容器网络中的固定地址 `172.30.0.5`，将以下设置合并到 `/var/lib/zerotier-one/local.conf`：

```json
{
  "settings": {
    "allowManagementFrom": ["127.0.0.1/32", "::1/128", "172.30.0.5/32"]
  }
}
```

请替换示例地址，保留其他必要的管理来源，修改后重启 ZeroTier。地址动态分配时，可使用范围尽可能小的专用管理子网。不要把管理 API 发布到公网。

下方示例将控制台端口绑定到宿主机回环地址，供本机 [HTTPS 反向代理](../docs/OPERATIONS.md#reverse-proxy) 使用。若反代也运行在容器中，将两个容器加入同一私有网络，省略宿主机端口映射，转发到 `http://tempest-zt:3000`。使用 HTTPS 前请配置可信代理地址。

日常管理只需以只读方式挂载控制器的数据目录，Tempest-ZT 只从其中读取 `authtoken.secret`。只读目录还能跟随控制器重写后的令牌，而单文件挂载会一直停在容器创建时看到的那个文件；令牌文件尚不存在时也不会出错。控制器令牌轮换后请重启 Tempest-ZT：运行中的进程持有启动时读取的令牌，重启前会一直用旧令牌发起请求。[实验性 Planet 功能](../docs/OPERATIONS.md#experimental-surface) 另需可写的密钥目录：在只读父目录之上再挂载该子目录为可写，并把 `signing_key_path` 指向它。

使用 Docker 运行 Tempest-ZT：

```bash
docker run -d \
  --name tempest-zt \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v /var/lib/zerotier-one:/var/lib/zerotier-one:ro \
  -v /path/to/tempest-zt-data:/app/data \
  ghcr.io/gt-610/tempest-zt:latest
```

或者使用 Docker Compose：

```yaml
services:
  tempest-zt:
    image: ghcr.io/gt-610/tempest-zt:latest
    container_name: tempest-zt
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
    volumes:
      - /var/lib/zerotier-one:/var/lib/zerotier-one:ro
      - /path/to/tempest-zt-data:/app/data
```

首次安装时，Tempest-ZT 会在启动输出中打印一次性安装令牌。通过以下命令查看：

```bash
docker logs tempest-zt | grep "Setup token"
```

打开控制台的 HTTPS 地址（在宿主机上也可访问 `http://127.0.0.1:3000`），按向导完成初始化：

1. 输入最近一次启动时打印的安装令牌，不是 ZeroTier 控制器令牌。
2. 填写容器内可访问的 ZeroTier 控制器 URL。
3. 填写容器内的控制器令牌**文件路径**（上述示例为 `/var/lib/zerotier-one/authtoken.secret`）。
4. 按需设置 SQLite 数据库路径。
5. 创建初始管理员账户。

初始化完成前，每次重启都会生成新的安装令牌。初始化完成后不再签发。

会话保存在 HttpOnly Cookie 中。任何可被可信网络之外访问的部署都应通过 HTTPS 提供服务；在纯 HTTP 下 Cookie 无法携带 `Secure` 标记，且会以明文传输。

## 文档

- [运行维护说明](../docs/OPERATIONS.md)

Tempest-ZT 的网页控制台与 HTTP 接口由同一个进程提供。前后端版本锁定、一起打包进同一个二进制，因此二者之间的内部接口不是对外支持的公开 API。如需了解，可阅读[内部 HTTP 参考](../docs/api/Tempest-ZT_API_Documentation.md)，但请预期它在任何版本中发生变化。

## 开发

前置条件：

- Go 1.26.12 或更高版本（需启用 CGO；1.27.x 须为 1.27.4+）
- Node.js 22.12 或更高版本（或 Bun 1.5+）
- 本地或 Docker 中运行的 ZeroTier 控制器

构建前后端一体的单二进制发布：

```bash
cd web
npm ci
npm run build
cd ..

# 前端产物会被嵌入二进制，因此必须先构建前端再编译服务端。
GOCACHE=/tmp/go-build GOMODCACHE=/tmp/go-mod go build -o ./build/tempest-zt ./cmd/tempest-zt
./build/tempest-zt   # 在 :3000 同时提供控制台与 API
```

监听端口固定为 3000，不提供配置项；在容器中，用户实际访问的端口由你自己的映射决定（例如 `-p 8080:3000`）。

Bun 同样可以作为前端工具链：用 `bun install` 代替 `npm ci`，并在脚本前加
`bun --bun run`（例如 `bun --bun run build`）。依赖锁定以
`web/package-lock.json` 为准，`bun.lock` 不纳入版本控制。

如需前端热重载，同时运行服务端与 Vite 开发服务器。开发服务器监听 3001，并把 `/api` 代理到 3000 上的服务端：

```bash
# 终端 1
go run ./cmd/tempest-zt

# 终端 2
cd web
npm run dev
```

## 许可证

[GNU GPL v3](../LICENSE)

## 法律声明

自 1.16.0 版本起，ZeroTier 的控制器组件采用[商业性的、专有的非开源许可协议](https://github.com/zerotier/ZeroTierOne/blob/main/nonfree/LICENSE.md)。

Tempest-ZT 不重新分发任何 ZeroTier 控制器代码，而是通过官方 API 与**独立安装**的 ZeroTier 控制器通信，避免落入 ZeroTier 控制器专有代码分发范围。

`Generate Planet` 功能基于 [ztnodeid-go](https://github.com/kmahyyg/ztnodeid-go) 修改，遵循其 GNU GPL v3 许可证，**并非**来自 ZeroTier 本身。

Tempest-ZT **不是** ZeroTier 的产品，也**不隶属于**、**不受认可于**、**不受支持于** ZeroTier, Inc.
