# Local Casino Lab (Rainbet-like)

**Research / demo only — no real gambling.** Offline-capable casino-style platform with provably fair games, admin tools, and a public transparency page.

## Features

- **Player UI** (`/player`): Dice, Mines, Roulette, Blackjack — balance, provably fair (server seed hash, client seed, nonce)
- **Admin/Cashier UI** (`/admin`): User list, credit/debit, seed rotation, bet limits
- **Provably Fair** (`/audit`): Recent bets, verify any bet by recomputing outcome from server seed + client seed + nonce + params
- **Transparency** (`/transparency`): Public stats, RTP by game, hash chain tip, game formulas, test vectors, verification tools

## Prerequisites

- **Node.js** 18.x or 20.x (LTS recommended)
- **npm** 9+ (comes with Node)

## Install & setup (from GitHub)

### 1. Clone the repo

```bash
git clone https://github.com/YOUR_USERNAME/Local_Cards.git
cd Local_Cards
```

(Replace `YOUR_USERNAME` with the repo owner, or use your fork’s URL.)

### 2. Install dependencies

From the repo root (monorepo with `api` and `web` workspaces):

```bash
npm install
```

### 3. Database setup

Uses **SQLite** (no separate database server). Create the DB and seed demo data:

```bash
npm run db:push
npm run db:seed
```

- `db:push` — applies the Prisma schema and creates `api/prisma/dev.db`
- `db:seed` — creates demo users and game limits

### 4. Run the app

**Development (recommended):**

```bash
npm run dev
```

- **API**: http://localhost:3000  
- **Web (Vite)**: http://localhost:5173 (proxies `/api` to the API)

Open **http://localhost:5173** in your browser (or the port Vite prints if 5173 is in use). Use **http://localhost:5173/player** for games, **/admin**, **/audit**, **/transparency** as needed.

**Production-style (single server, built frontend):**

```bash
npm run build
```

Then run the API (serves the built frontend from `api/web-dist`):

```bash
cd api && node dist/index.js
```

Or, if the API TypeScript build is skipped, run from source:

```bash
cd api && npx tsx src/index.ts
```

Then open **http://localhost:3000/player**.

> **Note:** The root `npm run build` builds both workspaces. If the API build fails (e.g. due to Prisma seed path), build only the web app: `npm run build --workspace=web`, then run the API with `npx tsx src/index.ts` from the `api` folder.

## Demo accounts

| User    | PIN / Password | Role   |
|---------|----------------|--------|
| `player`| `1234`         | PLAYER |
| `admin` | `admin`        | ADMIN  |

1. Log in as **admin** / **admin** → Admin → select “player” → Credit (e.g. 1000 cents, reason “Demo”).
2. Log in as **player** / **1234** → Games → play Dice, Mines, Roulette, or Blackjack.
3. **Audit**: recent bets; “Verify” with the revealed server seed (after Admin rotates seed) to recompute outcomes.
4. **Transparency**: public stats, RTP, formulas, test vectors (no login required).

## Project layout

```
Local_Cards/
├── api/                    # Backend (Fastify, Prisma)
│   ├── prisma/
│   │   ├── schema.prisma   # DB schema (SQLite)
│   │   ├── dev.db          # SQLite DB (created by db:push)
│   │   └── seed.ts         # Demo users + limits
│   └── src/
│       ├── index.ts        # Server entry, static SPA fallback
│       ├── lib/            # RNG, canonical JSON, ledger
│       ├── games/          # Dice, Mines, Roulette, Blackjack
│       ├── routes/         # auth, player, admin, bet, audit
│       └── auth.ts
├── web/                    # Frontend (React, Vite, Tailwind)
│   └── src/
│       ├── main.tsx        # Routes: /player, /admin, /audit, /transparency, /login
│       ├── api.ts          # API client
│       ├── Layout.tsx      # Auth, sidebar, wallet
│       ├── Player.tsx      # Games UI
│       ├── Admin.tsx
│       ├── Audit.tsx
│       └── Transparency.tsx
├── package.json            # Workspaces: api, web
└── README.md
```

## Stack

- **Backend**: Node.js, TypeScript, Fastify, Prisma, SQLite
- **Frontend**: React 18, Vite, Tailwind (dark + neon theme)
- **Provably fair**: HMAC-SHA256 RNG stream, canonical params, verification + test vectors

## Design notes

- **Server-authoritative**: All outcomes and balance changes are decided on the server.
- **Append-only ledger**: Balance = sum of ledger entries (credit/debit/wager/payout).
- **Provably fair**: Each bet stores `serverSeedHash`, `clientSeed`, `nonce`, `canonicalParams`, `algoVersion`; verification recomputes the RNG stream and outcome.
- **Transparency**: Public `/api/audit/stats` and `/api/audit/test-vectors` for stats and algorithm verification.

## License

MIT (research/demo use only).
