# Tempest-ZT

[**简体中文**](readme-i18n/README.zh-CN.md)

Tempest-ZT is a self-hosted web console for a separately installed ZeroTier controller. It provides a web UI for setup, user accounts, network and member management, network settings, and controller network import.

Tempest-ZT was released as **Tairitsu** before the project was renamed. The rename covers the image, the binary, the session cookie, the log file, and the default database file name. Existing data directories, configuration files, and stored controller tokens carry over, and the image is still published under the old name as well, so a deployment that pulls it keeps receiving releases until the transition ends. The [operations guide](docs/OPERATIONS.md#upgrading-from-tairitsu) lists the old and new names side by side.

## Features

- Setup wizard for controller connection, SQLite, and initial admin creation
- User registration, login, password change, session handling, admin transfer, admin-created users, password reset, and user deletion
- Network creation, detail view, member approval / rejection / removal, and per-network roles (owner, manager, operator, viewer)
- IPv4, IPv6, managed routes, DNS, and multicast settings
- Import takeover for controller networks not yet owned in Tempest-ZT
- Experimental `Planet` generation

## Screenshots

Screenshots come from a disposable test controller with synthetic demo data.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/en/networks.png" alt="Network management with owned and shared networks" width="100%">
      <sub><b>Networks</b><br>Owned and shared networks with per-network roles and member counts.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/en/network-devices.png" alt="Network devices and member authorization" width="100%">
      <sub><b>Devices</b><br>Approve members, assign managed IPs, and review pending devices.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/en/network-settings.png" alt="IPv4, IPv6, routes, DNS, and multicast settings" width="100%">
      <sub><b>Network settings</b><br>IPv4 and IPv6 assignment, managed routes, DNS, and multicast.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/en/users.png" alt="User management and administrator transfer" width="100%">
      <sub><b>User management</b><br>Accounts, one-time passwords, and administrator transfer.</sub>
    </td>
  </tr>
</table>

## Installation

Prerequisites:

- A ZeroTier controller that Tempest-ZT can reach
- Access to the controller token file
- A persistent directory for Tempest-ZT data
- Container runtime such as Docker or Podman

**Upgrading?** Keep the existing data directory and mounts. An initialized instance does not need setup again.

For a new installation, restrict the ZeroTier controller's management API to the source addresses it actually sees. For example, if Tempest-ZT has a fixed address of `172.30.0.5` on a dedicated container network, merge this setting into `/var/lib/zerotier-one/local.conf`:

```json
{
  "settings": {
    "allowManagementFrom": ["127.0.0.1/32", "::1/128", "172.30.0.5/32"]
  }
}
```

Replace the example address with your own, keep any other required management sources, and restart ZeroTier. For dynamic addresses, use the smallest dedicated management subnet. Do not publish the management API to the Internet.

The examples below bind the console to the host loopback for a local [HTTPS reverse proxy](docs/OPERATIONS.md#reverse-proxy). If the proxy runs in a sibling container, put both on the same private network, omit the host port mapping and proxy to `http://tempest-zt:3000`. Configure the trusted proxy address before using HTTPS.

For ordinary management, mount the controller's data directory read-only: Tempest-ZT only reads `authtoken.secret` from it. A read-only directory also picks up a token the controller rewrites, which a single-file mount would keep pinned to the file it saw at container creation, and it works when the file does not exist yet. After rotating the controller token, restart Tempest-ZT: the running process keeps the token it read at startup, so requests keep using the old token until it restarts. [Experimental Planet generation](docs/OPERATIONS.md#experimental-surface) additionally needs a writable key directory; mount that subdirectory read-write on top of the read-only parent and keep `signing_key_path` inside it.

Run Tempest-ZT with Docker:

```bash
docker run -d \
  --name tempest-zt \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v /var/lib/zerotier-one:/var/lib/zerotier-one:ro \
  -v /path/to/tempest-zt-data:/app/data \
  ghcr.io/gt-610/tempest-zt:latest
```

Or use Docker Compose:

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

While Tempest-ZT is uninitialized it prints a one-time setup token on startup. The
setup endpoints reject requests that do not carry it, so that finishing setup
first is not a race against anyone else who can reach the port. Read it from the
container output:

```bash
docker logs tempest-zt | grep "Setup token"
```

Open your HTTPS console URL (or `http://127.0.0.1:3000` on the host) and complete setup:

1. Enter the setup token from the latest startup, not the ZeroTier token.
2. Enter the controller URL reachable from the container.
3. Enter the controller token **file path** inside the container (`/var/lib/zerotier-one/authtoken.secret` in the examples).
4. Configure the SQLite database path if needed.
5. Create the initial administrator account.

The token is only valid for the current process: restart Tempest-ZT and a new one
is printed. It stops being issued at all once setup is complete.

Sessions are held in an HttpOnly cookie. Serve Tempest-ZT over HTTPS in any
deployment reachable beyond a trusted network; on plain HTTP the cookie cannot
carry the `Secure` flag and will also travel unencrypted.

## Documentation

- [Operations](docs/OPERATIONS.md)

Tempest-ZT serves its web console and its HTTP surface from a single process. The
frontend and server are version-locked and ship in one binary, so the internal
endpoints between them are not a supported public API. See the
[internal HTTP reference](docs/api/Tempest-ZT_API_Documentation.md) if you need to
read it; expect it to change in any release.

## Development

Prerequisites:

- Go 1.26.12 or later with CGO enabled (1.27.x must be 1.27.4 or later)
- Node.js 22.12 or later (or Bun 1.5+)
- A local or Dockerized ZeroTier controller

Build frontend and backend for a single-binary release:

```bash
cd web
npm ci
npm run build
cd ..

# The frontend bundle is embedded, so build it before the server.
GOCACHE=/tmp/go-build GOMODCACHE=/tmp/go-mod go build -o ./build/tempest-zt ./cmd/tempest-zt
./build/tempest-zt   # serves the console and the API on :3000
```

The listening port is fixed at 3000 and is not configurable; in a container,
decide the port users reach with your own mapping (for example `-p 8080:3000`).

Bun is also supported as the frontend toolchain: run `bun install` instead of
`npm ci`, and prefix the scripts with `bun --bun run` (for example
`bun --bun run build`). `web/package-lock.json` is the canonical lockfile;
`bun.lock` is not committed.

For frontend development with hot reload, run the server and the Vite dev
server together. The dev server listens on 3001 and proxies `/api` to the
server on 3000:

```bash
# terminal 1
go run ./cmd/tempest-zt

# terminal 2
cd web
npm run dev
```

## License

[GNU GPL v3](LICENSE)

## Legal Notice

Since version 1.16.0, ZeroTier's controller component is licensed under a [commercial source-available non-free license](https://github.com/zerotier/ZeroTierOne/blob/main/nonfree/LICENSE.md).

Tempest-ZT does not redistribute any ZeroTier controller code. It talks to a **separately installed** ZeroTier controller through the official API and stays outside ZeroTier's non-free controller codebase.

The `Generate Planet` feature is modified from [ztnodeid-go](https://github.com/kmahyyg/ztnodeid-go) under GNU GPL v3 License, **not** from ZeroTier itself.

Tempest-ZT is **not** a ZeroTier product and is **not affiliated with, endorsed by, or supported by ZeroTier, Inc.**
