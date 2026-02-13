async function req<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = res.statusText;
    if (text) {
      try {
        const j = JSON.parse(text);
        msg = (j && typeof j.error === 'string') ? j.error : text;
      } catch {
        msg = text;
      }
    }
    throw new Error(msg);
  }
  return text ? JSON.parse(text) : ({} as T);
}

export type User = { id: string; username: string; role: string };
export type PlayerState = {
  balance: number; serverSeedHash: string; clientSeed: string;
  nonce: number; algoVersion: string;
};
export type DiceResult = {
  result: number; win: boolean; multiplier: number; payout: number; profit: number;
};
export type RouletteBetResult = {
  betType: string; number?: number; amount: number;
  win: boolean; multiplier: number; payout: number;
};
export type RouletteResult = {
  result: number; color: string;
  bets: RouletteBetResult[];
  totalPayout: number; totalWager: number; profit: number;
};
export type BlackjackCard = { rank: string; suit: string; value: number };
export type BlackjackDealResult = {
  gameId: string; roundStarted: boolean; finished: boolean;
  playerCards: BlackjackCard[]; dealerCards: BlackjackCard[];
  playerTotal: number; dealerShowing?: number; dealerTotal?: number;
  outcome?: string; multiplier?: number; payout?: number;
  balance: number;
};
export type BlackjackMoveResult = {
  action: string; finished: boolean;
  playerCards: BlackjackCard[]; dealerCards: BlackjackCard[];
  playerTotal: number; dealerShowing?: number; dealerTotal?: number;
  outcome?: string; multiplier?: number; payout?: number;
  balance: number; wager?: number;
  // Split
  isSplit?: boolean; hand2Cards?: BlackjackCard[]; hand2Total?: number;
  hand2Outcome?: string; hand2Payout?: number; activeHand?: number;
  hand1Bust?: boolean;
  // Insurance
  insuranceAvailable?: boolean; canSplit?: boolean;
  insurancePaid?: boolean; insuranceLost?: boolean;
};
export type MoveResult = {
  action: string; tileIndex?: number; isMine?: boolean;
  multiplier?: number; nextPayout?: number; payout?: number;
  balance: number; finished?: boolean; minePositions?: number[];
};
export type BetRow = {
  betId: string; userId?: string; gameId: string; wager: number; payout: number; profit?: number;
  serverSeedHash: string; clientSeed: string; nonce: number; algoVersion: string;
  canonicalParams: string; resultJson: string; createdAt?: string;
};
export type LedgerEntry = {
  id: string; type: string; amount: number; reason: string | null; createdAt: string;
};
export type AdminUser = { id: string; username: string; role: string; balance: number };

export const api = {
  // Auth
  login: (username: string, pin: string) =>
    req<{ user: User }>('/api/login', { method: 'POST', body: JSON.stringify({ username, pin }) }),
  logout: () =>
    req<{ ok: boolean }>('/api/logout', { method: 'POST' }),
  me: () =>
    req<{ user: User }>('/api/me'),

  // Player
  playerState: () =>
    req<PlayerState>('/api/player/state'),
  setClientSeed: (clientSeed: string) =>
    req<{ ok: boolean }>('/api/player/client-seed', { method: 'POST', body: JSON.stringify({ clientSeed }) }),

  // Bets
  bet: (gameId: string, wager: number, params?: Record<string, unknown>) =>
    req<{
      betId?: string; gameId: string; balance: number;
      // Dice
      result?: DiceResult;
      // Roulette
      // (result is also used for roulette)
      // Mines
      roundStarted?: boolean;
      totalTiles?: number; gridSide?: number; mineCount?: number;
      // Blackjack
      finished?: boolean;
      playerCards?: BlackjackCard[]; dealerCards?: BlackjackCard[];
      playerTotal?: number; dealerShowing?: number; dealerTotal?: number;
      outcome?: string; multiplier?: number; payout?: number;
      canSplit?: boolean; insuranceAvailable?: boolean;
      immediateDealerBlackjack?: boolean;
    }>('/api/bet', { method: 'POST', body: JSON.stringify({ gameId, wager, params }) }),

  gameMove: (gameId: string, tileIndex?: number, cashout?: boolean, action?: string) =>
    req<MoveResult & BlackjackMoveResult>('/api/game/move', {
      method: 'POST',
      body: JSON.stringify({ gameId, tileIndex, cashout, action }),
    }),

  cashout: (gameId: string) =>
    req<MoveResult>('/api/cashout', { method: 'POST', body: JSON.stringify({ gameId }) }),

  // Admin
  adminUsers: () =>
    req<{ users: AdminUser[] }>('/api/admin/users'),
  adminCredit: (userId: string, amount: number, reason: string) =>
    req<{ ok: boolean; balance: number }>('/api/admin/credit', { method: 'POST', body: JSON.stringify({ userId, amount, reason }) }),
  adminDebit: (userId: string, amount: number, reason: string) =>
    req<{ ok: boolean; balance: number }>('/api/admin/debit', { method: 'POST', body: JSON.stringify({ userId, amount, reason }) }),
  adminSeedRotate: (userId: string) =>
    req<{ revealed: { serverSeed: string; serverSeedHash: string }; ok: boolean }>('/api/admin/seed/rotate', { method: 'POST', body: JSON.stringify({ userId }) }),
  adminLedger: (userId?: string) =>
    req<{ entries: { id: string; userId: string; type: string; amount: number; reason: string | null; createdAt: string }[] }>('/api/admin/ledger' + (userId ? `?userId=${userId}` : '')),
  adminLimits: () =>
    req<{ limits: { id: number; gameId: string; minBet: number; maxBet: number }[] }>('/api/admin/limits'),
  adminSetLimit: (gameId: string, minBet: number, maxBet: number) =>
    req<{ ok: boolean; limit: { gameId: string; minBet: number; maxBet: number } }>('/api/admin/limits', { method: 'POST', body: JSON.stringify({ gameId, minBet, maxBet }) }),

  // Audit
  auditFeed: (params?: { limit?: number; gameId?: string }) => {
    const q = new URLSearchParams();
    if (params?.limit != null) q.set('limit', String(params.limit));
    if (params?.gameId) q.set('gameId', params.gameId);
    return req<{ bets: BetRow[] }>('/api/audit/feed' + (q.toString() ? '?' + q.toString() : ''));
  },
  auditMyBets: (params?: { limit?: number; gameId?: string }) => {
    const q = new URLSearchParams();
    if (params?.limit != null) q.set('limit', String(params.limit));
    if (params?.gameId) q.set('gameId', params.gameId);
    return req<{ bets: BetRow[] }>('/api/audit/my-bets' + (q.toString() ? '?' + q.toString() : ''));
  },
  auditVerify: (p: { gameId: string; serverSeed: string; clientSeed: string; nonce: number; canonicalParams: string; algoVersion?: string }) =>
    req<{ recomputed: unknown; serverSeedHash: string }>('/api/audit/verify', { method: 'POST', body: JSON.stringify(p) }),
  auditStats: (params?: { gameId?: string; since?: string }) => {
    const q = new URLSearchParams();
    if (params?.gameId) q.set('gameId', params.gameId);
    if (params?.since) q.set('since', params.since);
    return req<{
      totalBets: number; totalWagered: number; totalPaidOut: number; rtpPct: number;
      rtpByGame: Record<string, { bets: number; wagered: number; paidOut: number; rtpPct: number }>;
      hashChainTip: { hash: string | null; prevHash: string | null; id: string; createdAt: string } | null;
    }>('/api/audit/stats' + (q.toString() ? '?' + q.toString() : ''));
  },
  auditTestVectors: () =>
    req<{
      algoVersion: string;
      vectors: Array<{
        gameId: string;
        serverSeed: string;
        clientSeed: string;
        nonce: number;
        canonicalParams: string;
        expectedOutcome: unknown;
      }>;
    }>('/api/audit/test-vectors'),

  // Player (ledger = transaction history)
  playerLedger: (limit?: number) =>
    req<{ entries: { id: string; type: string; amount: number; reason: string | null; createdAt: string }[] }>('/api/player/ledger' + (limit != null ? `?limit=${limit}` : '')),

  // Public: game bet limits (for display)
  getLimits: () =>
    req<{ limits: { gameId: string; minBet: number; maxBet: number }[] }>('/api/limits'),
};
