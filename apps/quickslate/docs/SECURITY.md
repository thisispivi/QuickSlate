# Security

QuickSlate has no telemetry, external fonts, analytics scripts, or third-party note processing. Server error reporting to Bugsink is off unless `BUGSINK_DSN` is set. Browser assets are served from the same host. Raw HTML processing is disabled in the visual editor, and a restrictive content security policy disallows external scripts, frames, and objects. Images linked in a note over HTTPS load from their host so web images render; the browser sends no referrer, but that host sees the viewer's address and request time. Plain HTTP images stay blocked.

Passwords are hashed with Argon2id. Session cookies are HttpOnly, SameSite=Strict, Secure under HTTPS, and expire after 30 days. Only token hashes are stored. Password changes revoke other sessions. Login and setup have rate limits; first-run setup additionally requires a random operator token and uses a database lock to prevent concurrent registrations.

All authenticated routes scope data to the session's account. Unsafe requests require both the exact configured `Origin` and a custom header. SQL is parameterised. Inputs, imports, and browser persistence are validated. Uploaded filenames never determine storage paths. Raster image formats are detected from file content. Only PNG, JPEG, GIF, WebP, and AVIF display inline; other formats are served as downloads with a sandboxed response policy.

## Reverse proxy

Set `APP_URL=https://notes.example.com` and proxy to the published application port. Examples:

```caddyfile
notes.example.com {
    reverse_proxy 127.0.0.1:15555
}
```

```nginx
server {
    listen 443 ssl;
    server_name notes.example.com;
    client_max_body_size 26m;
    location / {
        proxy_pass http://127.0.0.1:15555;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Configure TLS certificates using your normal Nginx deployment. With Traefik, use an HTTPS router targeting service port 3000 on a shared Docker network. The app does not require special WebSocket rules. Preserve Origin and Host headers, and match the proxy upload limit to `MAX_UPLOAD_MB` with room for multipart overhead.

Behind a reverse proxy, set `TRUST_PROXY` to the address the app sees for the proxy, such as the Docker network gateway, or to a narrowly scoped CIDR. Without it every visitor shares the proxy's address, so one client can exhaust the login and API rate limits for everyone. The app serves plain HTTP only, so an `https:` `APP_URL` always means a proxy: in production the app refuses to start until `TRUST_PROXY` is set. For a local HTTP setup it may stay empty; the first forwarded request from an untrusted address then logs an `untrusted_proxy` event with that address. Do not trust every forwarded address on an exposed application port, and restrict direct network access to the app when using a proxy. The default `QUICKSLATE_PORT=127.0.0.1:15555` publishes the app on loopback only, so a proxy on the same host is the only way in; set `QUICKSLATE_PORT=15555` to publish it on every interface only when no proxy runs on the host.

Offline notes reside in browser storage and are not application-encrypted. Signing out removes them from that browser once every change has synced. Use trusted device accounts and disk encryption. Browser storage clearing removes unsynced drafts; wait for Saved before clearing site data. Server backups and host directories are sensitive and should have appropriate filesystem access controls and encrypted off-host storage.

Report vulnerabilities privately to the repository maintainer. Avoid putting note contents, credentials, cookies, or setup tokens in public issue reports.
