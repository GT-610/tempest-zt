# Tempest-ZT

面向独立安装 ZeroTier 控制器的自托管 Web 控制台，提供初始化、用户账户、网络与成员管理、网络设置，以及控制器网络导入等能力。

Tempest-ZT 以前被称为 **Tairitsu**。镜像目前同时以新旧两个名称发布，仍拉取旧名称的部署在过渡期内会继续收到更新。[从 Tairitsu 升级](#从-tairitsu-升级) 列出了新旧名称对照。

## 功能

- 设置向导：控制器连接、SQLite、初始管理员创建
- 用户能力：注册、登录、修改密码、会话管理、管理员转让、管理员创建用户、重置密码、删除用户
- 网络创建、详情查看，以及成员授权 / 拒绝 / 移除
- IPv4、IPv6、Managed Routes、DNS、多播设置
- 导入尚未被 Tempest-ZT 接管的控制器网络
- 实验性的 `Planet` 生成功能

## 界面预览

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

请替换示例地址，保留其他必要的管理来源，修改后重启 ZeroTier。地址动态分配时，可使用范围尽可能小的专用管理子网。**不要把 ZeroTier API 发布到公网**。

下方示例将控制台发布到宿主机回环地址，供 [HTTPS 反向代理](#反向代理) 使用；可信代理与请求头配置见该节。

日常管理只需以只读方式挂载控制器的数据目录，Tempest-ZT 只从其中读取 `authtoken.secret`。只读目录还能跟随控制器重写后的令牌，而单文件挂载会一直停在容器创建时看到的那个文件；令牌文件尚不存在时也不会出错。控制器令牌轮换后请重启 Tempest-ZT：运行中的进程持有启动时读取的令牌，重启前会一直用旧令牌发起请求。[实验性 Planet 功能](#实验性-planet-生成) 另需可写的密钥目录：在只读父目录之上再挂载该子目录为可写，并把 `signing_key_path` 指向它。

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

## 反向代理

让控制台只发布在回环地址（`127.0.0.1:3000`），由前面的反向代理终止 HTTPS。代理在宿主机上时转发到 `http://127.0.0.1:3000`，在与 Tempest-ZT 同网络的旁路容器中时转发到 `http://tempest-zt:3000`。只有连接来自受信任的代理时，Tempest-ZT 才会采信转发头中的客户端地址与协议。

### 可信代理

由回环地址发起的代理连接默认受信任，包括同一容器内的代理，以及 Tempest-ZT 以二进制直接运行在宿主机上时的本机代理。若 Tempest-ZT 运行在容器中，宿主机流量经端口映射后从容器网络的网关进入，因此必须把该网关列入 `TEMPEST_ZT_TRUSTED_PROXIES`：

```bash
# Docker：逐行列出容器接入的每个网络
docker inspect tempest-zt --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}}={{$net.Gateway}}{{"\n"}}{{end}}'
# Podman：逐行列出容器接入的每个网络
podman inspect tempest-zt --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}}={{$net.Gateway}}{{"\n"}}{{end}}'
```

如修改过容器名，把 `tempest-zt` 换成实际名称。每行格式为 `<网络名>=<网关>`；请选用承载代理连接的那个网络的网关。下文只有单个网络的 Compose 示例只会输出一行。若容器接入多个网络，请挑出与代理共享的那个网络的网关，并只把该网关填进 `TEMPEST_ZT_TRUSTED_PROXIES`。然后把这个地址传给 Tempest-ZT 并重启：

```yaml
services:
  tempest-zt:
    environment:
      TEMPEST_ZT_TRUSTED_PROXIES: "<gateway>"
```

把 `<gateway>` 换成上方命令输出的地址。用 `docker run` 时以 `-e TEMPEST_ZT_TRUSTED_PROXIES="<gateway>"` 传入同一个值。多个代理可用逗号分隔，填写地址或 CIDR 范围，例如 `172.17.0.1,10.0.0.0/8`。

若代理运行在旁路容器中，将两个容器放入同一个私有网络并转发到 `http://tempest-zt:3000`，再把 `TEMPEST_ZT_TRUSTED_PROXIES` 设为代理容器在该网络中的地址，或设为一个专供这些容器使用的网络 CIDR。只列出属于该代理的地址或范围：受信任范围内的任何对端都能设置转发头。无法解析的条目会被忽略，并在服务端日志中记录警告。

### 代理请求头

让代理发送协议，并在 `X-Forwarded-For` 中追加调用方地址。一个最小化的 nginx 配置：

```nginx
server {
    listen 443 ssl;
    server_name zt.example.com;
    ssl_certificate     /etc/ssl/zt/fullchain.pem;
    ssl_certificate_key /etc/ssl/zt/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

请使用 `$proxy_add_x_forwarded_for` 而不是 `$http_x_forwarded_for`：前者会追加对端地址，后者会原样转发调用方提供的值，让调用方自行选择限速键。`X-Forwarded-Proto $scheme` 告诉 Tempest-ZT 浏览器使用的是 HTTPS，进程据此给会话 Cookie 加上 `Secure` 标记并发送 HSTS。

`X-Forwarded-For` 是默认的客户端地址请求头。若代理发送的是 `X-Real-IP`，设置 `TEMPEST_ZT_PROXY_HEADER=X-Real-IP`。若要完全停止信任回环代理，设置 `TEMPEST_ZT_TRUSTED_PROXY_LOOPBACK=false`。修改这些变量后重启 Tempest-ZT。

### 验证

通过代理访问控制台：

```bash
curl -sI https://zt.example.com/ | grep -i strict-transport-security
# Strict-Transport-Security: max-age=31536000; includeSubDomains
```

登录后，会话 Cookie 也带有 `Secure`。如果二者缺失，说明 Tempest-ZT 不信任该代理，或代理没有发送 `X-Forwarded-Proto`。

### 不要缓存应用外壳

控制台的 `index.html` 引用了编译进当前二进制的带哈希资源文件名。跨升级保留 HTML 缓存，会让页面向新二进制请求已不存在的文件，结果是服务端健康但控制台空白。进程会为外壳发送 `Cache-Control: no-store` 和 `CDN-Cache-Control: no-store`，但缓存 HTML 的边缘规则会覆盖源站设置。请关闭主机上的 HTML 缓存，并在升级后清除；只有 `/assets/` 带哈希，适合长期缓存。用残留的 `web/dist` 副本而不是把 `/` 代理到进程，也会造成同样的故障。

## 从 Tairitsu 升级

迁移后的部署会保留数据目录、数据库、配置文件和已保存的 ZeroTier 令牌，只有以下名称发生变化：

| 项目 | 新名称 | 旧名称 |
| --- | --- | --- |
| 镜像与容器 | `ghcr.io/gt-610/tempest-zt` | `ghcr.io/gt-610/tairitsu` |
| 二进制 | `tempest-zt` | `tairitsu` |
| 会话 Cookie | `tempest-zt_session` | `tairitsu_session` |
| 日志文件 | `logs/tempest-zt.log` | `logs/tairitsu.log` |
| 默认数据库文件 | `data/tempest-zt.db` | `data/tairitsu.db` |

环境变量是例外：`TEMPEST_ZT_*` 优先，旧的 `TAIRITSU_*` 名称仍然有效。每处回退都会在启动时记录一次日志，并说明应替换的名称，方便时改掉即可。

镜像目前同时以新旧两个名称发布，仍拉取 `ghcr.io/gt-610/tairitsu` 的部署会继续收到更新。切换只需修改 `image` 字段。旧名称停止发布后，拉取旧镜像仍然会成功，部署会悄无声息地停留在该名称下的最后一个版本。为避免这种情况，管理员登录时会看到一次性提示，列出两个镜像名称；提示可关闭本次访问或永久关闭，选择保存在浏览器中。

发布镜像为多架构索引，同时覆盖 `linux/amd64` 和 `linux/arm64`。升级后所有人需要重新登录。`config.json` 中已记录的数据库路径会保留；只有未配置路径时使用的默认文件名发生了变化。

从仍使用 `network_viewers` 的版本升级会自动完成：首次启动时，原有只读共享会被复制为 `network_grants` 中的 `viewer` 授权，随后旧表被删除。现有访问权限保持不变，无需手动操作；服务端日志会记录行数。

## 实验性 Planet 生成

`Planet` 生成功能可用于受控测试，但仍属**实验性**功能。

签名密钥配置错误时不会报错，只会静默失效：

- 每个生成的 planet 都指定一个后继密钥，其自身的下一次更新必须由该密钥签名。存储的密钥对会在每次生成时前进：原本公布的密钥成为签名密钥，并写入新的后继密钥，无需手动轮换。
- **按生成顺序部署 planet。** 即使某次生成的输出未部署，它也会消耗下一次生成所需的签名密钥。连续生成两次却只部署第二个，得到的 planet 会由当前已部署世界不接受的密钥签名。请一次只生成并部署一个。
- 返回错误的生成可以直接重试。失败的尝试不会破坏已存储的密钥对，重试得到的 planet 仍会被已部署世界接受。
- **响应丢失或无法确定时，不要盲目重试。** 生成可能已经成功，签名密钥已前进却没有 planet 携带相应声明。每次生成前请备份签名密钥目录（其中保存私钥，注意访问权限）；响应不确定时先恢复生成前的密钥对，再重新生成。
- 未配置签名密钥目录时，生成使用一次性密钥对且不保存后继密钥，后续生成无法为该 planet 签署更新。该模式仅用于一次性测试世界。要发布更新，请设置 `signing_key_path` 并保留该目录。
- 已存在密钥对时，生成密钥会被拒绝。替换已存储的密钥对会破坏由此部署的 planet 的更新链；如需新身份，请明确删除这两个密钥文件。

## 开发

前置条件：

- Go 1.26.12 或更高版本（需启用 CGO；1.27.x 须为 1.27.4+）
- Node.js 22.18+（22.x 系列）、24.x 或 26.x+（或 Bun 1.5+）
- 本地或容器中运行的 ZeroTier 控制器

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
