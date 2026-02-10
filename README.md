# Local Casino Lab (Rainbet-like)

**Research / demo only — no real gambling.** Offline-capable casino-style platform with a central server and player kiosk.

## Features

- **Player UI** (`/player`): Dice and Mines games, balance, provably fair commitment (server seed hash, client seed, nonce)
- **Admin/Cashier UI** (`/admin`): User list, credit users (no debit in MVP UI for simplicity)
- **Audit UI** (`/audit`): Recent bets, verify any bet by recomputing outcome from server seed + client seed + nonce + params

## Stack

- **Backend**: Node.js, TypeScript, Fastify, Prisma, SQLite
- **Frontend**: React, Vite, Tailwind (dark + neon theme)
- **Provably fair**: HMAC-SHA256 RNG stream, canonical params, verification endpoint

## Quick start

1. **Install** (from repo root):
   ```bash
   npm install
   ```

2. **Database**:
   ```bash
   npm run db:push
   npm run db:seed
   ```
   Creates user `player` (PIN `1234`) and `admin` (password `admin`).

3. **Run**:
   - **Option A — dev (API + web separate):**
     ```bash
     npm run dev
     ```
     API: http://localhost:3000  
     Web dev server: http://localhost:5173 (proxies `/api` to 3000). Open http://localhost:5173/player.

   - **Option B — production-style (single server):**
     ```bash
     npm run build
     cd api && npm run db:push && npm run db:seed && npm run dev
     ```
     Then open http://localhost:3000/player (serves built frontend from `api/web-dist`).

4. **Usage**
   - Log in as **player** / **1234** → play Dice or Mines. Credit the player from Admin first (log in as **admin** / **admin**).
   - Log in as **admin** / **admin** → go to Admin, select user “player”, add amount (e.g. 1000 cents), reason “Demo”, Credit.
   - Open **Audit** to see recent bets; use “Verify” and enter the server seed (after an admin rotates the seed, the old one is revealed) to recompute the outcome.

## Project layout

```
api/                 # Backend
  prisma/            # Schema + seed
  src/
    lib/             # canonical JSON, RNG stream, ledger
    games/           # Dice, Mines engines
    routes/          # auth, player, admin, bet, audit
web/                 # React frontend
  src/               # Player, Admin, Audit pages + api client
```

## Design notes

- **Server-authoritative**: All outcomes and balance changes are decided on the server.
- **Append-only ledger**: Balance = sum of ledger entries (credit/debit/wager/payout).
- **Provably fair**: Each bet stores `serverSeedHash`, `clientSeed`, `nonce`, `canonicalParams`, `algoVersion`; verification recomputes the RNG stream and outcome.
- **Kiosk**: Point a browser (or kiosk device) at `http://CENTRAL_IP:3000/player` for the player experience.

## License

MIT (research/demo use only).
