# Security

QuickSlate has no telemetry, external fonts, analytics scripts, or third-party
note processing. Error reporting to Bugsink is off unless `BUGSINK_DSN`,
`BUGSINK_DSN_BACKUP` or `VITE_BUGSINK_DSN` is set, and reports never hold error
messages or note content. `VITE_BUGSINK_DSN` also adds its origin to the
`connect-src` policy and is visible to anyone who opens the app. Browser assets
are served from the same host. Raw HTML processing is disabled in the visual
editor, and a restrictive content security policy disallows external scripts,
frames, and objects. Images linked in a note over HTTPS load from their host so
web images render; the browser sends no referrer, but that host sees the
viewer's address and request time. Plain HTTP images stay blocked.

Passwords are hashed with Argon2id. Session cookies are HttpOnly and
SameSite=Strict. Under an `https:` `APP_URL` the cookie is named
`__Host-quickslate_session`, which forces `Secure`, `Path=/` and no `Domain`;
over local HTTP it is `quickslate_session`. A session ends after 30 days, or
sooner when it goes unused for 7 days; its last use is recorded at most once an
hour. Only token hashes are stored. Password changes replace the current token
and revoke all previous sessions. There is no fixed session count limit. Setup
and password changes reject a small local list of common passwords. Existing
passwords still work at login.

QuickSlate keeps single-account setup simple by relying on a password. For a
second factor, restrict access through a VPN or an authenticating proxy. While
signed in, notes are readable by anyone with access to the browser profile.
Protect the device and sign out on shared devices. Security fixes are
prioritized by impact and shipped through normal checked releases. There is no
guaranteed patch deadline. Login, setup and password change have rate limits;
first-run setup additionally requires a random operator token and uses a
database lock to prevent concurrent registrations.

Failed authentication is logged as structured warnings for tools such as
fail2ban. Each carries `event` and the client address `ip`, which respects
`TRUST_PROXY`: `authentication_failed` for a wrong username or password,
`setup_token_rejected` for a wrong setup token, `password_change_failed` for a
wrong current password, and `auth_rate_limited`, with the `route`, when an auth
route answers 429. Usernames, passwords, tokens and cookies are never logged.

`/api/health` answers `{ "status": "ok" }`, or 503 with
`{ "status": "unavailable" }` when PostgreSQL does not respond; the database
answer is cached for five seconds. When `HEALTH_CHECK_TOKEN` (16 characters or
more) is set, a request sending it as `Authorization: Bearer <token>` also gets
the application version and `checks: { "database": "up" | "down" }`. The token
is compared in constant time; without it nobody gets those details.

All authenticated routes scope data to the session's account. Unsafe requests
require both the exact configured `Origin` and a custom header. SQL is
parameterised. Inputs, imports, and browser persistence are validated. Uploaded
filenames never determine storage paths. Raster image formats are detected from
file content. Only PNG, JPEG, GIF, WebP, and AVIF display inline; other formats
are served as downloads with a sandboxed response policy.

## Reverse proxy

Set `APP_URL=https://notes.example.com` and proxy to the published application
port. Examples:

```caddyfile
notes.example.com {
    @static path /assets/* /icon.svg /sw.js
    encode @static zstd gzip
    reverse_proxy 127.0.0.1:15555
}
```

```nginx
server {
    listen 443 ssl;
    server_name notes.example.com;
    client_max_body_size 26m;
    location /assets/ {
        gzip on;
        gzip_vary on;
        gzip_types application/javascript text/javascript text/css image/svg+xml;
        proxy_pass http://127.0.0.1:15555;
        proxy_set_header Host $host;
    }
    location / {
        proxy_pass http://127.0.0.1:15555;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Configure TLS certificates using your normal Nginx deployment. With Traefik, use
an HTTPS router targeting service port 3000 on a shared Docker network. The app
does not require special WebSocket rules. Preserve Origin and Host headers, and
match the proxy upload limit to `MAX_UPLOAD_MB` with room for multipart
overhead.

Behind a reverse proxy, set `TRUST_PROXY` to the address the app sees for the
proxy, such as the Docker network gateway, or to a narrowly scoped CIDR. Without
it every visitor shares the proxy's address, so one client can exhaust the login
and API rate limits for everyone. The app serves plain HTTP only, so an `https:`
`APP_URL` always means a proxy: in production the app refuses to start until
`TRUST_PROXY` is set. For a local HTTP setup it may stay empty; the first
forwarded request from an untrusted address then logs an `untrusted_proxy` event
with that address. Do not trust every forwarded address on an exposed
application port, and restrict direct network access to the app when using a
proxy. The default `QUICKSLATE_PORT=127.0.0.1:15555` publishes the app on
loopback only, so a proxy on the same host is the only way in; set
`QUICKSLATE_PORT=15555` to publish it on every interface only when no proxy runs
on the host.

Offline notes reside in browser storage and are not application-encrypted.
Signing out removes them from that browser once every change has synced. Use
trusted device accounts and disk encryption. Browser storage clearing removes
unsynced drafts; wait for Saved before clearing site data. Server backups and
host directories are sensitive and should have appropriate filesystem access
controls and encrypted off-host storage.

Report vulnerabilities privately through the repository's
[Report a vulnerability](https://github.com/thisispivi/QuickSlate/security/advisories/new)
form. Avoid putting note contents, credentials, cookies, or setup tokens in a
public issue.
