# Tempest-ZT

[**简体中文**](readme-i18n/README.zh-CN.md)

Tempest-ZT is a self-hosted web console for a separately installed ZeroTier controller, providing setup, user accounts, network and member management, network settings, and controller network import.

Tempest-ZT was previously called **Tairitsu**. The image is still published under both names, so deployments that still pull the old name keep receiving updates during the transition. [Upgrading from Tairitsu](#upgrading-from-tairitsu) lists the old and new names side by side.

## Features

- Setup wizard for controller connection, SQLite, and initial admin creation
- User registration, login, password change, session handling, admin transfer, admin-created users, password reset, and user deletion
- Network creation, detail view, member approval / rejection / removal, and per-network roles (owner, manager, operator, viewer)
- IPv4, IPv6, managed routes, DNS, and multicast settings
- Import takeover for controller networks not yet owned in Tempest-ZT
- Experimental `Planet` generation

## Screenshots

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

Replace the example address with your own, keep any other required management sources, and restart ZeroTier. For dynamic addresses, use the smallest dedicated management subnet. **Do not publish the ZeroTier API to the Internet.**

The examples below publish the console on host loopback for an [HTTPS reverse proxy](#reverse-proxy); that section covers trusted-proxy and header configuration.

For ordinary management, mount the controller's data directory read-only: Tempest-ZT only reads `authtoken.secret` from it. A read-only directory also picks up a token the controller rewrites, which a single-file mount would keep pinned to the file it saw at container creation, and it works when the file does not exist yet. After rotating the controller token, restart Tempest-ZT: the running process keeps the token it read at startup, so requests keep using the old token until it restarts. [Experimental Planet generation](#experimental-planet-generation) additionally needs a writable key directory; mount that subdirectory read-write on top of the read-only parent and keep `signing_key_path` inside it.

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

## Reverse proxy

Keep the console published on loopback (`127.0.0.1:3000`) and terminate HTTPS in
a reverse proxy in front of it. The proxy forwards to `http://127.0.0.1:3000`
when it runs on the host, or to `http://tempest-zt:3000` when it runs in a
sibling container. Tempest-ZT reads the client address and scheme from
forwarding headers only when the connecting proxy is trusted.

### Trusted proxies

A proxy connecting from loopback is trusted by default. This covers a proxy in
the same container, or a host proxy when Tempest-ZT runs as a binary on the
host. When Tempest-ZT runs in a container, the published port delivers host
traffic from the container network's gateway, so that gateway must be listed in
`TEMPEST_ZT_TRUSTED_PROXIES`:

```bash
# Docker: one line per network attached to the container
docker inspect tempest-zt --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}}={{$net.Gateway}}{{"\n"}}{{end}}'
# Podman: one line per network attached to the container
podman inspect tempest-zt --format '{{range $name, $net := .NetworkSettings.Networks}}{{$name}}={{$net.Gateway}}{{"\n"}}{{end}}'
```

Replace `tempest-zt` with the container name if you changed it. Each line has the
form `<network>=<gateway>`; use the gateway of the network that carries the
proxy connection. The single-network Compose example below prints one line. If
the container is attached to several networks, pick the gateway of the network
shared with the proxy and list only that gateway in
`TEMPEST_ZT_TRUSTED_PROXIES`. Then pass the address to Tempest-ZT and restart it:

```yaml
services:
  tempest-zt:
    environment:
      TEMPEST_ZT_TRUSTED_PROXIES: "<gateway>"
```

Replace `<gateway>` with the address printed above. With `docker run`, pass the
same value with `-e TEMPEST_ZT_TRUSTED_PROXIES="<gateway>"`. Several proxies can
be given comma-separated as addresses or CIDR ranges, for example
`172.17.0.1,10.0.0.0/8`.

For a proxy in a sibling container, put both containers on one private network,
forward to `http://tempest-zt:3000`, and set `TEMPEST_ZT_TRUSTED_PROXIES` to the
proxy container's address on that network, or to the CIDR of a network dedicated
to these containers. Only list addresses and ranges that belong to the proxy:
any peer in a trusted range may set forwarding headers. Unparseable entries are
ignored with a warning in the server log.

### Proxy headers

Make the proxy send the scheme and append the caller's address to
`X-Forwarded-For`. A minimal nginx server block:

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

Use `$proxy_add_x_forwarded_for`, not `$http_x_forwarded_for`: the former appends
the peer address, while the latter forwards a caller-supplied header and lets
callers choose their own rate-limit key. `X-Forwarded-Proto $scheme` tells
Tempest-ZT the browser used HTTPS, which is what makes it mark the session
cookie `Secure` and send HSTS.

`X-Forwarded-For` is the default client-address header. If the proxy sends
`X-Real-IP` instead, set `TEMPEST_ZT_PROXY_HEADER=X-Real-IP`. To stop trusting
loopback proxies entirely, set `TEMPEST_ZT_TRUSTED_PROXY_LOOPBACK=false`.
Restart Tempest-ZT after changing any of these variables.

### Verify

Request the console through the proxy:

```bash
curl -sI https://zt.example.com/ | grep -i strict-transport-security
# Strict-Transport-Security: max-age=31536000; includeSubDomains
```

After signing in, the session cookie also carries `Secure`. Both are missing when
Tempest-ZT does not trust the proxy or the proxy omits `X-Forwarded-Proto`.

### Do not cache the app shell

The console's `index.html` names the hashed assets of the build it was compiled
into. An HTML cache that survives an upgrade asks the new binary for filenames
that no longer exist, so the page loads blank while the server is healthy. The
process sends `Cache-Control: no-store` and `CDN-Cache-Control: no-store`, but
an edge rule that caches HTML overrides the origin. Turn HTML caching off for
the host and purge it after an upgrade; only `/assets/` is hashed and meant to
be cached long term. Serving a leftover copy of `web/dist` instead of proxying
`/` to the process causes the same failure.

## Upgrading from Tairitsu

A deployment that moves over keeps its data directory, database, configuration
file, and stored ZeroTier token; only these names changed:

| What | New | Old |
| --- | --- | --- |
| Image and container | `ghcr.io/gt-610/tempest-zt` | `ghcr.io/gt-610/tairitsu` |
| Binary | `tempest-zt` | `tairitsu` |
| Session cookie | `tempest-zt_session` | `tairitsu_session` |
| Log file | `logs/tempest-zt.log` | `logs/tairitsu.log` |
| Default database file | `data/tempest-zt.db` | `data/tairitsu.db` |

Environment variables are the exception: `TEMPEST_ZT_*` takes precedence, and
old `TAIRITSU_*` names still work. Each fallback is logged once at startup with
the name to replace, so rename them when convenient.

Both image names are published for now, so a deployment that still pulls
`ghcr.io/gt-610/tairitsu` keeps receiving releases. Switching is one edit to the
`image` field. When the old name stops being published, pulling it still
succeeds, so the deployment silently stays on the last version published under
that name. To avoid that surprise, the console shows the administrator a
one-time notice on sign-in naming both images; it can be dismissed for the
current visit or for good, and that choice is kept in the browser.

Published images are multi-architecture indexes covering `linux/amd64` and
`linux/arm64`. Everyone signs in again after the upgrade because the session
cookie is scoped to the new name. A database path already recorded in
`config.json` is kept; only the default name used when no path is configured
changed.

Upgrading from a release that used `network_viewers` is automatic: on first
start, Tempest-ZT copies every legacy read-only share into `network_grants` as a
`viewer` grant and removes the old table. Access is preserved and no manual step
is needed; the server log records the row counts.

## Experimental Planet generation

`Planet` generation is available for controlled testing but remains
**experimental**: treat it as a separate test surface and validate it
independently before production use.

Getting the signing keys wrong fails silently:

- Each generated planet names a successor key that its own next update must be
  signed by. The stored key pair advances on every generation: the advertised
  key becomes the signer and a fresh successor is written. There is nothing to
  rotate by hand.
- **Deploy generated planets in generation order.** A generation consumes the
  signer for the next one even if its output is never deployed. Generating twice
  and deploying only the second produces a planet signed by a key the currently
  deployed world does not accept. Generate and deploy one at a time.
- A generation that returns an error can be retried. A failed attempt leaves the
  stored pair usable, so the retry still produces an acceptable planet.
- **A generation whose response is lost or doubtful must not be retried blind.**
  It may have succeeded and advanced the signer without producing a planet that
  carries the advertisement. Back up the signing-key directory before each
  generation — it holds private keys, so restrict access — and restore that
  pre-generation pair before generating again.
- Without a signing-key directory, generation uses a throwaway pair and stores
  no successor, so no later generation can sign an update for that planet. That
  mode is for a one-shot test world. Set `signing_key_path` and keep the
  directory to publish updates.
- Generating keys refuses when a pair already exists. Replacing a stored pair
  breaks the update chain of planets already deployed from it; remove the two
  key files deliberately to start a new identity.

## Development

Prerequisites:

- Go 1.26.12 or later with CGO enabled (1.27.x must be 1.27.4 or later)
- Node.js 22.18+ on the 22.x line, 24.x, or 26.x+ (or Bun 1.5+)
- A local or containerized ZeroTier controller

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
