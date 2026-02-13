# Port forwarding and hosting by domain

This guide covers exposing the app to the internet and serving it under a domain with HTTPS.

## Overview

- **App**: Single Node server (Fastify) on one port (default `3000`). It serves the built frontend and all `/api` routes.
- **Goal**: Access the app at `https://yourdomain.com` from anywhere.

You will:
1. Port forward on your router so the server is reachable.
2. Point a domain to your public IP (or use dynamic DNS).
3. Put a reverse proxy in front (recommended) for HTTPS and a single public port.

---

## 1. Port forwarding (router)

Your app listens on **port 3000** (or `PORT`). To reach it from the internet:

1. Find your machine’s **local IP** (e.g. `192.168.1.100`):  
   - Windows: `ipconfig` → IPv4 Address  
   - Mac/Linux: `ifconfig` or `ip addr`
2. Log into your **router** (often `192.168.1.1` or `192.168.0.1`).
3. Open **Port Forwarding / Virtual Server / NAT**.
4. Add a rule:
   - **External port**: e.g. `3000` (or `80` if you’ll use a reverse proxy on the same machine; see below).
   - **Internal IP**: your machine’s local IP (e.g. `192.168.1.100`).
   - **Internal port**: `3000` (where the Node app runs).
   - **Protocol**: TCP (and UDP if the router asks).

Then from the internet you can use: `http://YOUR_PUBLIC_IP:3000` (replace with your public IP from e.g. [whatismyip.com](https://whatismyip.com)).

**If your public IP changes** (typical for home connections), use **dynamic DNS** (step 2).

---

## 2. Domain and DNS

### Option A: Domain pointing to your server

1. Buy a domain (e.g. Namecheap, Cloudflare, Google Domains).
2. In the DNS settings for that domain, add an **A record**:
   - **Name**: `@` (root) or a subdomain like `casino`.
   - **Value**: your **public IP** (the one you used above).
   - **TTL**: 300–3600.

Result: `yourdomain.com` or `casino.yourdomain.com` will resolve to your server.

### Option B: Dynamic DNS (changing home IP)

If your ISP changes your public IP:

1. Use a **dynamic DNS** provider (e.g. No-IP, DuckDNS, or your router’s built-in DDNS).
2. Install their updater on your PC or configure the router to update the hostname when the IP changes.
3. Create a hostname like `mycasino.ddns.net` and point it to your current public IP.
4. Optionally add a **CNAME** from your own domain to that hostname (e.g. `play.yourdomain.com` → `mycasino.ddns.net`).

---

## 3. Reverse proxy and HTTPS (recommended)

Serving on port 3000 only is fine for testing. For a real “hosted by domain” setup you want:

- **HTTPS** (so cookies and login work securely).
- **Port 443** (so users can use `https://yourdomain.com` without `:3000`).

Use a **reverse proxy** on the same machine. It listens on 80/443 and forwards to your Node app on 3000.

### Option A: Caddy (simple, auto HTTPS)

1. Install [Caddy](https://caddyserver.com/docs/install).
2. From the machine that runs the app, ensure the app is listening on `0.0.0.0:3000` (your app already uses `host: '0.0.0.0'`).
3. Create a Caddyfile (e.g. `/etc/caddy/Caddyfile` or `./Caddyfile`):

```caddyfile
yourdomain.com {
    reverse_proxy localhost:3000
}
```

4. Run Caddy (with sudo if using ports 80/443):

```bash
caddy run
# or
caddy run --config Caddyfile
```

Caddy will get a certificate (e.g. Let’s Encrypt) and redirect HTTP→HTTPS. Users open `https://yourdomain.com`.

**Port forwarding**: Forward **external 443** (and optionally 80) to this machine’s **443** (and 80). If Caddy runs on the same PC as the app, forward to that PC’s local IP; internal ports 80 and 443.

### Option B: Nginx

1. Install nginx.
2. Use Certbot for a certificate: `certbot certonly --standalone -d yourdomain.com` (stop nginx during cert issue) or use nginx + certbot plugin.
3. Nginx config example:

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$server_name$request_uri;
}
server {
    listen 443 ssl;
    server_name yourdomain.com;
    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key  /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

4. Reload nginx. Forward external 80/443 to this machine’s 80/443.

---

## 4. App settings for production / HTTPS

When the site is served over **HTTPS** behind a proxy:

1. **Session cookie** must be `secure: true` so the browser sends it only over HTTPS. The app can use an env var for this (see below).
2. **Trust proxy**: So Fastify sees the correct `X-Forwarded-Proto` / host. You can register `@fastify/formbody` if needed; for session, the cookie settings matter most.
3. **Strong secret**: Set `SESSION_SECRET` to a long random string (e.g. 32+ chars) in production.

Example production env (same machine as app):

```bash
export NODE_ENV=production
export PORT=3000
export SESSION_SECRET="your-long-random-secret-at-least-32-chars"
# Optional: tell the app it’s behind HTTPS so cookies are secure
export USE_HTTPS=1
```

Then run the app (after building the frontend):

```bash
cd api
npm run build   # from repo root: builds web into api/web-dist
npm run db:push
npm run db:seed
node dist/index.js   # or npm run dev / pm2
```

---

## 5. Quick checklist

| Step | Action |
|------|--------|
| 1 | Build frontend: `npm run build` (from repo root; outputs to `api/web-dist`). |
| 2 | Run API: `cd api && node dist/index.js` (or `npm run dev`), listen on `0.0.0.0:3000`. |
| 3 | Router: Forward external port (e.g. 443 or 3000) → same machine, internal 443 or 3000. |
| 4 | DNS: A record (or CNAME) for your domain → your public IP. |
| 5 | Reverse proxy: Caddy or nginx on 80/443, proxy to `localhost:3000`, HTTPS on. |
| 6 | Env: `SESSION_SECRET`, `USE_HTTPS=1` (or equivalent) so session cookie is secure. |

After this, the app is **port forwarded and hosted by domain** at `https://yourdomain.com`.
