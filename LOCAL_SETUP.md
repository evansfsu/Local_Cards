# Local-Only Setup (No Internet)

This guide confirms how the project fits the **local, offline-first** design in `local_rainbet_like_architecture.txt` and how to run the **central server on one device** and the **player client on another**.

---

## Compliance with the Architecture Document

The current system **remains compliant** with the original requirements:

| Requirement | Status |
|-------------|--------|
| **No internet required** | The app does not depend on the internet. It runs on your LAN; no external services or APIs are required for core operation. |
| **Central machine (server + admin + audit)** | One Node.js backend serves all three UIs: `/player`, `/admin`, `/audit`. Same process, same database. |
| **Client device (player kiosk only)** | The player device only needs a browser pointed at the central server’s URL. No game logic runs on the client. |
| **Client untrusted / server authoritative** | Outcomes, balances, and win/loss are decided only on the server. The kiosk only sends requests and displays responses. |
| **Append-only ledger** | Balance is derived from ledger entries (credit/debit/wager/payout); balance is never “set” directly. |
| **Provably fair, reproducible** | Bets are replayable from stored inputs (server seed, client seed, nonce, params, algoVersion). |
| **Single backend, one database, one web app** | One API process, one SQLite DB, one built frontend with three routes/roles. |

**Optional document:** `HOSTING.md` describes how to expose the app to the internet and use a domain (port forwarding, DNS, HTTPS). That is **optional**. If you do not follow it, the system is still **local-only** and does not need any external access.

---

## Two-Device Deployment: Central Server vs Player Client

The architecture doc specifies:

- **Device A (central):** Runs the server and can also be used for Admin and Audit.
- **Device B (player):** Only runs a browser pointed at the Player UI on the central server.

This is **supported** by the current system.

### Device A — Central machine (server + optional admin/audit)

1. On the machine that will act as the “casino box”:
   - Install Node, clone the repo, run `npm install`, `npm run build`, then in `api`: `npm run db:push`, `npm run db:seed`, and start the server (e.g. `npm run dev` or `node dist/index.js`).
2. The server listens on **all interfaces** (`host: '0.0.0.0'`), so it accepts connections from other devices on the same LAN.
3. On **this same machine** you can open:
   - `http://localhost:3000/player` — player UI (for testing)
   - `http://localhost:3000/admin` — admin/cashier UI (credit users, manage limits, etc.)
   - `http://localhost:3000/audit` — provably fair / audit UI

So the **server and central admin/audit** run on **one device**.

### Device B — Player client (kiosk or browser)

1. Ensure Device B is on the **same LAN** as Device A.
2. Find the **IP address of Device A** on that LAN (e.g. `192.168.1.100`).  
   - Windows: `ipconfig` → IPv4.  
   - Mac/Linux: `ifconfig` or `ip addr`.
3. On Device B, open a browser (or kiosk-mode browser) and go to:
   - **`http://CENTRAL_IP:3000/player`**  
   Example: `http://192.168.1.100:3000/player`
4. No extra software is required on Device B. It only needs:
   - Network connectivity to Device A.
   - A browser that can reach `http://CENTRAL_IP:3000`.

The player logs in (e.g. `player` / `1234`), and all game and balance logic runs on the central server (Device A). Device B never decides outcomes.

### Summary

- **Server/central admin:** Run on **one device** (Device A). Same process serves `/player`, `/admin`, `/audit`.
- **Player client:** Run on **another device** (Device B) by opening `http://CENTRAL_IP:3000/player` in a browser.
- **No internet** is required; only LAN access from Device B to Device A.
- **HOSTING.md** is only for optional internet/domain hosting and does not change the local-only, two-device design.
