import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { getSessionUser, requireAuth } from '../auth.js';
import { getBalance, appendLedger } from '../lib/ledger.js';
import { getAlgoVersion, serverSeedHash } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';
import { playDice, diceVerificationPayload, type DiceParams } from '../games/dice.js';
import { generateMinesPositions, getMultiplier, type MinesParams } from '../games/mines.js';
import {
  playRoulette, spinRoulette, isWinningBet, getPayoutMultiplier,
  rouletteVerificationPayload, getNumberColor,
  type RouletteParams, type RouletteBetType,
} from '../games/roulette.js';
import {
  shuffleDeck, dealInitial, playDealer, resolveHand, handTotal, isBlackjack,
  blackjackVerificationPayload, type BlackjackParams, type Card,
} from '../games/blackjack.js';

const prisma = new PrismaClient();

// ── Per-user mutex to prevent concurrent bet processing ──────────────
const userLocks = new Map<string, Promise<unknown>>();
function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = userLocks.get(userId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  userLocks.set(userId, next);
  next.finally(() => { if (userLocks.get(userId) === next) userLocks.delete(userId); });
  return next;
}

// ── Mines cashout helper (shared between /game/move and /cashout) ─────
async function minesCashout(userId: string) {
  const round = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId, gameId: 'mines' } } });
  if (!round) throw new Error('No active mines round');
  const state = JSON.parse(round.stateJson) as MinesState;
  if (state.finished) throw new Error('Round already finished');
  if (state.revealed.length === 0) throw new Error('Reveal at least one tile before cashing out');

  const mult = getMultiplier(state.revealed.length, state.mineCount, state.gridSide);
  const payout = Math.floor(state.wager * mult);
  await appendLedger(prisma, userId, 'BET_PAYOUT', payout, null, null);
  await prisma.bet.create({
    data: {
      userId, gameId: 'mines', wager: state.wager, payout, profit: payout - state.wager,
      paramsJson: canonicalString({ gridSize: state.gridSide, mineCount: state.mineCount }),
      resultJson: JSON.stringify({ cashout: true, revealedCount: state.revealed.length, multiplier: mult, payout }),
      serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed,
      nonce: round.nonce, algoVersion: round.algoVersion,
    },
  });
  await prisma.gameRound.delete({ where: { userId_gameId: { userId, gameId: 'mines' } } });
  const balance = await getBalance(prisma, userId);
  return { action: 'cashout' as const, payout, multiplier: mult, balance, finished: true, minePositions: state.minePositions };
}

// ── Blackjack resolve helpers ─────────────────────────────────────────

/** Switch to next split hand, or play dealer and resolve all hands */
async function finishBlackjack(userId: string): Promise<unknown> {
  const round = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId, gameId: 'blackjack' } } });
  if (!round) throw new Error('No active blackjack round');
  const state = JSON.parse(round.stateJson) as BlackjackState;

  // If split and still on hand 0 → switch to hand 1
  if (state.isSplit && state.activeHand === 0) {
    state.activeHand = 1;
    const h2Total = handTotal(state.hand2Cards);

    // If hand 2 is already 21, resolve everything
    if (h2Total === 21) {
      await prisma.gameRound.update({
        where: { userId_gameId: { userId, gameId: 'blackjack' } },
        data: { stateJson: JSON.stringify(state) },
      });
      return resolveBlackjack(userId);
    }

    await prisma.gameRound.update({
      where: { userId_gameId: { userId, gameId: 'blackjack' } },
      data: { stateJson: JSON.stringify(state) },
    });
    const balance = await getBalance(prisma, userId);
    return {
      action: 'stand', finished: false,
      isSplit: true, activeHand: 1,
      playerCards: state.playerCards, hand2Cards: state.hand2Cards,
      dealerCards: [state.dealerCards[0], { rank: '?', suit: '?', value: 0 }],
      playerTotal: handTotal(state.playerCards), hand2Total: h2Total,
      dealerShowing: handTotal([state.dealerCards[0]]),
      balance, wager: state.wager,
    };
  }

  return resolveBlackjack(userId);
}

/** Play dealer and resolve all player hands. */
async function resolveBlackjack(userId: string): Promise<unknown> {
  const round = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId, gameId: 'blackjack' } } });
  if (!round) throw new Error('No active blackjack round');
  const state = JSON.parse(round.stateJson) as BlackjackState;

  const h1Total = handTotal(state.playerCards);
  const h2Total = state.isSplit ? handTotal(state.hand2Cards) : -1;
  const allBusted = h1Total > 21 && (!state.isSplit || h2Total > 21);

  if (!allBusted) {
    const { dealerCards: finalDealer, deckIdx } = playDealer(state.deck, state.dealerCards, state.deckIdx);
    state.dealerCards = finalDealer;
    state.deckIdx = deckIdx;
  }

  // Resolve hand 1
  let r1 = resolveHand(state.playerCards, state.dealerCards);
  if (state.isSplit && r1.outcome === 'blackjack') r1 = { outcome: 'win', multiplier: 2 };
  const payout1 = Math.floor(state.wager * r1.multiplier);
  state.outcome = r1.outcome;
  state.finished = true;

  // Resolve hand 2 if split
  let r2: { outcome: string; multiplier: number } | null = null;
  let payout2 = 0;
  if (state.isSplit) {
    let rr = resolveHand(state.hand2Cards, state.dealerCards);
    if (rr.outcome === 'blackjack') rr = { outcome: 'win', multiplier: 2 };
    r2 = rr;
    payout2 = Math.floor(state.hand2Wager * rr.multiplier);
  }

  const totalPayout = payout1 + payout2;
  const totalWager = state.wager + (state.isSplit ? state.hand2Wager : 0) + state.insuranceBet;
  if (totalPayout > 0) await appendLedger(prisma, userId, 'BET_PAYOUT', totalPayout, null, null);

  await prisma.bet.create({
    data: {
      userId, gameId: 'blackjack', wager: totalWager, payout: totalPayout,
      profit: totalPayout - totalWager,
      paramsJson: canonicalString({ decks: state.decks }),
      resultJson: JSON.stringify({
        playerCards: state.playerCards, dealerCards: state.dealerCards,
        playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards),
        outcome: r1.outcome, multiplier: r1.multiplier,
        ...(state.isSplit ? {
          isSplit: true, hand2Cards: state.hand2Cards,
          hand2Total: handTotal(state.hand2Cards), hand2Outcome: r2?.outcome,
        } : {}),
      }),
      serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed,
      nonce: round.nonce, algoVersion: round.algoVersion,
    },
  });
  await prisma.gameRound.delete({ where: { userId_gameId: { userId, gameId: 'blackjack' } } });
  const balance = await getBalance(prisma, userId);
  return {
    action: 'stand', finished: true,
    outcome: r1.outcome, multiplier: r1.multiplier, payout: totalPayout,
    playerCards: state.playerCards, dealerCards: state.dealerCards,
    playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards),
    ...(state.isSplit ? {
      isSplit: true, hand2Cards: state.hand2Cards,
      hand2Total: handTotal(state.hand2Cards), hand2Outcome: r2?.outcome, hand2Payout: payout2,
    } : {}),
    balance,
  };
}

type MinesState = {
  minePositions: number[]; revealed: number[]; wager: number; finished: boolean;
  gridSide: number; mineCount: number;
};

type BlackjackState = {
  deck: Card[]; playerCards: Card[]; dealerCards: Card[];
  deckIdx: number; wager: number; finished: boolean; outcome: string | null;
  decks: number; doubled: boolean;
  // Split
  isSplit: boolean; hand2Cards: Card[]; hand2Wager: number;
  hand2Doubled: boolean; activeHand: number;
  // Insurance
  insuranceBet: number; insuranceAvailable: boolean; insuranceDecided: boolean;
  // Dealer BJ before player acted — require "See result" to finish
  immediateDealerBlackjack?: boolean;
};

export default async function betRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuth());

  // Default limits (cents) when no row in DB — always enforce
  const DEFAULT_MIN_CENTS = 50;
  const DEFAULT_MAX_CENTS = 10000;

  // ─── Place a new bet ──────────────────────────────────────────────
  fastify.post<{
    Body: { gameId: string; wager: number; params?: Record<string, unknown> };
  }>('/api/bet', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const body = req.body ?? {};
    const gameId = typeof body.gameId === 'string' ? body.gameId : '';
    const wagerRaw = body.wager;
    const wager = Math.max(1, Math.floor(Number(wagerRaw) || 0));
    const params = body.params ?? {};
    if (!gameId || wager <= 0) {
      return reply.status(400).send({ error: 'gameId and positive wager (cents) required' });
    }

    return withUserLock(user.id, async () => {
      const balance = await getBalance(prisma, user.id);
      if (balance < wager) return reply.status(400).send({ error: 'Insufficient balance' });

      const limitRow = await prisma.gameLimit.findUnique({ where: { gameId } });
      const minBet = limitRow?.minBet ?? DEFAULT_MIN_CENTS;
      const maxBet = limitRow?.maxBet ?? DEFAULT_MAX_CENTS;
      if (wager < minBet) return reply.status(400).send({ error: `Minimum bet is $${(minBet / 100).toFixed(2)}` });
      if (wager > maxBet) return reply.status(400).send({ error: `Maximum bet is $${(maxBet / 100).toFixed(2)}` });

      const pf = await prisma.provablyFairState.findUnique({ where: { userId: user.id } });
      if (!pf) return reply.status(500).send({ error: 'Provably fair state not initialized' });

      const nonce = pf.nonce + 1;
      const seed = pf.serverSeed;
      const clientSeed = pf.clientSeed;
      const algoVersion = getAlgoVersion();

      // ── DICE ────────────────────────────────────────────────────────
      if (gameId === 'dice') {
        const target = Number(params.target);
        const diceParams: DiceParams = {
          target: isNaN(target) ? 50 : Math.max(1, Math.min(98, target)),
          over: Boolean(params.over),
        };
        const cpStr = canonicalString(diceParams);
        const { result, win, multiplier } = playDice(seed, clientSeed, nonce, diceParams);
        const payout = win ? Math.floor(wager * multiplier) : 0;
        const profit = payout - wager;

        await appendLedger(prisma, user.id, 'BET_WAGER', wager, null, null);
        if (payout > 0) await appendLedger(prisma, user.id, 'BET_PAYOUT', payout, null, null);
        await prisma.provablyFairState.update({ where: { userId: user.id }, data: { nonce } });

        const bet = await prisma.bet.create({
          data: {
            userId: user.id, gameId: 'dice', wager, payout, profit,
            paramsJson: cpStr,
            resultJson: JSON.stringify({ result, win, multiplier }),
            serverSeedHash: pf.serverSeedHash, clientSeed, nonce, algoVersion,
          },
        });

        const newBalance = await getBalance(prisma, user.id);
        return {
          betId: bet.id, gameId: 'dice',
          result: { result, win, multiplier, payout, profit },
          balance: newBalance,
          verification: diceVerificationPayload(seed, clientSeed, nonce, diceParams, wager, result, win, payout),
        };
      }

      // ── ROULETTE (multi-bet) ────────────────────────────────────────
      if (gameId === 'roulette') {
        // Accept array of bets: [{betType, number?, amount}]
        // Falls back to single-bet for backwards compat
        type BetEntry = { betType: RouletteBetType; number?: number; amount: number };
        let bets: BetEntry[] = [];

        if (Array.isArray(params.bets)) {
          bets = (params.bets as BetEntry[]).map(b => ({
            betType: (b.betType as RouletteBetType) || 'red',
            number: b.betType === 'straight' ? Math.min(36, Math.max(0, Number(b.number) || 0)) : undefined,
            amount: Math.max(1, Math.round(Number(b.amount) || 0)),
          }));
        } else {
          // Legacy single bet
          const betType = (params.betType as RouletteBetType) || 'red';
          const betNumber = betType === 'straight' ? Math.min(36, Math.max(0, Number(params.number) || 0)) : undefined;
          bets = [{ betType, number: betNumber, amount: wager }];
        }

        const totalWager = bets.reduce((s, b) => s + b.amount, 0);
        if (totalWager !== wager) {
          return reply.status(400).send({ error: `Wager mismatch: body=${wager}, sum=${totalWager}` });
        }

        // Spin once — result is independent of bets
        const { result, color } = spinRoulette(seed, clientSeed, nonce);

        // Resolve each bet
        const betResults = bets.map(b => {
          const rp: RouletteParams = { betType: b.betType, number: b.number };
          const win = isWinningBet(result, rp);
          const mult = win ? getPayoutMultiplier(b.betType) : 0;
          const payout = win ? Math.floor(b.amount * (mult + 1)) : 0;
          return { ...b, win, multiplier: mult, payout };
        });

        const totalPayout = betResults.reduce((s, b) => s + b.payout, 0);
        const profit = totalPayout - totalWager;

        await appendLedger(prisma, user.id, 'BET_WAGER', totalWager, null, null);
        if (totalPayout > 0) await appendLedger(prisma, user.id, 'BET_PAYOUT', totalPayout, null, null);
        await prisma.provablyFairState.update({ where: { userId: user.id }, data: { nonce } });

        const cpStr = canonicalString({ bets: bets.map(b => ({ betType: b.betType, number: b.number, amount: b.amount })) });
        const bet = await prisma.bet.create({
          data: {
            userId: user.id, gameId: 'roulette', wager: totalWager, payout: totalPayout, profit,
            paramsJson: cpStr,
            resultJson: JSON.stringify({ result, color, bets: betResults }),
            serverSeedHash: pf.serverSeedHash, clientSeed, nonce, algoVersion,
          },
        });

        const newBalance = await getBalance(prisma, user.id);
        return {
          betId: bet.id, gameId: 'roulette',
          result: { result, color, bets: betResults, totalPayout, totalWager, profit },
          balance: newBalance,
        };
      }

      // ── BLACKJACK (start new hand) ──────────────────────────────────
      if (gameId === 'blackjack') {
        const existing = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });
        if (existing) await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });

        const decks = Math.min(Math.max(Number(params.decks) || 6, 1), 8);
        const bjParams: BlackjackParams = { decks };
        const deck = shuffleDeck(seed, clientSeed, nonce, bjParams);
        const { playerCards, dealerCards, deckIdx } = dealInitial(deck);

        await appendLedger(prisma, user.id, 'BET_WAGER', wager, null, null);
        await prisma.provablyFairState.update({ where: { userId: user.id }, data: { nonce } });

        const pBJ = isBlackjack(playerCards);
        const dealerShowsAce = dealerCards[0].rank === 'A';
        const canSplit = playerCards[0].value === playerCards[1].value;

        const state: BlackjackState = {
          deck, playerCards, dealerCards, deckIdx, wager,
          finished: false, outcome: null, decks, doubled: false,
          isSplit: false, hand2Cards: [], hand2Wager: 0, hand2Doubled: false, activeHand: 0,
          insuranceBet: 0, insuranceAvailable: dealerShowsAce && !pBJ, insuranceDecided: false,
        };

        // Dealer shows Ace (player doesn't have BJ) → offer insurance first
        if (dealerShowsAce && !pBJ) {
          await prisma.gameRound.create({
            data: { userId: user.id, gameId: 'blackjack', stateJson: JSON.stringify(state), nonce, serverSeed: seed, clientSeed, algoVersion },
          });
          const newBalance = await getBalance(prisma, user.id);
          return {
            gameId: 'blackjack', roundStarted: true, finished: false,
            playerCards, dealerCards: [dealerCards[0], { rank: '?', suit: '?', value: 0 }],
            playerTotal: handTotal(playerCards), dealerShowing: handTotal([dealerCards[0]]),
            insuranceAvailable: true, canSplit, balance: newBalance,
          };
        }

        // Player blackjack — resolve immediately
        const dBJ = isBlackjack(dealerCards);
        if (pBJ) {
          const { outcome, multiplier } = resolveHand(playerCards, dealerCards);
          state.finished = true; state.outcome = outcome;
          const payout = Math.floor(wager * multiplier);
          if (payout > 0) await appendLedger(prisma, user.id, 'BET_PAYOUT', payout, null, null);
          await prisma.bet.create({
            data: {
              userId: user.id, gameId: 'blackjack', wager, payout, profit: payout - wager,
              paramsJson: canonicalString(bjParams),
              resultJson: JSON.stringify({ playerCards, dealerCards, playerTotal: handTotal(playerCards), dealerTotal: handTotal(dealerCards), outcome, multiplier }),
              serverSeedHash: pf.serverSeedHash, clientSeed, nonce, algoVersion,
            },
          });
          const newBalance = await getBalance(prisma, user.id);
          return {
            gameId: 'blackjack', roundStarted: true, finished: true,
            outcome, multiplier, payout, playerCards, dealerCards,
            playerTotal: handTotal(playerCards), dealerTotal: handTotal(dealerCards), balance: newBalance,
          };
        }
        // Dealer blackjack — require player to click "See result" before resolving
        if (dBJ) {
          state.immediateDealerBlackjack = true;
          state.outcome = 'lose';
          await prisma.gameRound.create({
            data: { userId: user.id, gameId: 'blackjack', stateJson: JSON.stringify(state), nonce, serverSeed: seed, clientSeed, algoVersion },
          });
          const newBalance = await getBalance(prisma, user.id);
          return {
            gameId: 'blackjack', roundStarted: true, finished: false,
            playerCards, dealerCards: [dealerCards[0], { rank: '?', suit: '?', value: 0 }],
            playerTotal: handTotal(playerCards), dealerShowing: handTotal([dealerCards[0]]),
            immediateDealerBlackjack: true, canSplit: false, insuranceAvailable: false, balance: newBalance,
          };
        }

        // Normal hand
        await prisma.gameRound.create({
          data: { userId: user.id, gameId: 'blackjack', stateJson: JSON.stringify(state), nonce, serverSeed: seed, clientSeed, algoVersion },
        });
        const newBalance = await getBalance(prisma, user.id);
        return {
          gameId: 'blackjack', roundStarted: true, finished: false,
          playerCards, dealerCards: [dealerCards[0], { rank: '?', suit: '?', value: 0 }],
          playerTotal: handTotal(playerCards), dealerShowing: handTotal([dealerCards[0]]),
          canSplit, insuranceAvailable: false, balance: newBalance,
        };
      }

      // ── MINES ───────────────────────────────────────────────────────
      if (gameId === 'mines') {
        const existing = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId: user.id, gameId: 'mines' } } });
        if (existing) {
          await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'mines' } } });
        }

        const gridSide = Math.min(Math.max(Number(params.gridSize) || 5, 3), 8);
        const totalTiles = gridSide * gridSide;
        const mineCount = Math.min(Math.max(Number(params.mineCount) || 3, 1), totalTiles - 1);
        const mp: MinesParams = { gridSize: gridSide, mineCount };
        const minePositions = generateMinesPositions(seed, clientSeed, nonce, mp);

        await appendLedger(prisma, user.id, 'BET_WAGER', wager, null, null);
        await prisma.provablyFairState.update({ where: { userId: user.id }, data: { nonce } });

        await prisma.gameRound.create({
          data: {
            userId: user.id, gameId: 'mines',
            stateJson: JSON.stringify({ minePositions, revealed: [], wager, finished: false, gridSide, mineCount }),
            nonce, serverSeed: seed, clientSeed, algoVersion,
          },
        });

        const newBalance = await getBalance(prisma, user.id);
        return { gameId: 'mines', roundStarted: true, totalTiles, gridSide, mineCount, balance: newBalance };
      }

      return reply.status(400).send({ error: 'Unknown gameId' });
    });
  });

  // ─── Multi-step move (mines reveal / cashout, blackjack hit/stand/double) ──
  fastify.post<{
    Body: { gameId: string; tileIndex?: number; cashout?: boolean; action?: string };
  }>('/api/game/move', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const { gameId, tileIndex, cashout, action } = req.body ?? {};

    return withUserLock(user.id, async () => {
      // ── MINES ──
      if (gameId === 'mines') {
        if (cashout) {
          try { return await minesCashout(user.id); }
          catch (e: unknown) { return reply.status(400).send({ error: (e as Error).message }); }
        }

        const round = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId: user.id, gameId: 'mines' } } });
        if (!round) return reply.status(400).send({ error: 'No active mines round' });

        const state = JSON.parse(round.stateJson) as MinesState;
        if (state.finished) return reply.status(400).send({ error: 'Round already finished' });

        if (tileIndex == null) return reply.status(400).send({ error: 'tileIndex required' });
        const idx = Number(tileIndex);
        if (state.revealed.includes(idx)) return reply.status(400).send({ error: 'Tile already revealed' });

        const isMine = state.minePositions.includes(idx);
        state.revealed.push(idx);

        if (isMine) {
          state.finished = true;
          await prisma.bet.create({
            data: {
              userId: user.id, gameId: 'mines', wager: state.wager, payout: 0, profit: -state.wager,
              paramsJson: canonicalString({ gridSize: state.gridSide, mineCount: state.mineCount }),
              resultJson: JSON.stringify({ hitMine: true, mineHitIndex: idx, revealed: state.revealed }),
              serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed,
              nonce: round.nonce, algoVersion: round.algoVersion,
            },
          });
          await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'mines' } } });
          const balance = await getBalance(prisma, user.id);
          return { action: 'reveal', tileIndex: idx, isMine: true, finished: true, balance, minePositions: state.minePositions };
        }

        const mult = getMultiplier(state.revealed.length, state.mineCount, state.gridSide);
        const nextPayout = Math.floor(state.wager * mult);
        await prisma.gameRound.update({
          where: { userId_gameId: { userId: user.id, gameId: 'mines' } },
          data: { stateJson: JSON.stringify(state) },
        });
        const balance = await getBalance(prisma, user.id);
        return { action: 'reveal', tileIndex: idx, isMine: false, multiplier: mult, nextPayout, balance, finished: false };
      }

      // ── BLACKJACK ──
      if (gameId === 'blackjack') {
        const round = await prisma.gameRound.findUnique({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });
        if (!round) return reply.status(400).send({ error: 'No active blackjack hand' });
        const state = JSON.parse(round.stateJson) as BlackjackState;
        if (state.finished) return reply.status(400).send({ error: 'Hand already finished' });

        const saveThenFinish = async () => {
          await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
          return finishBlackjack(user.id);
        };

        // ─── Reveal dealer blackjack (player had no chance to act) ─────
        if (action === 'reveal_dealer_bj') {
          if (!state.immediateDealerBlackjack) {
            return reply.status(400).send({ error: 'Not waiting for dealer blackjack reveal' });
          }
          const outcome = 'lose';
          const multiplier = 0;
          const payout = 0;
          await prisma.bet.create({
            data: {
              userId: user.id, gameId: 'blackjack', wager: state.wager, payout, profit: -state.wager,
              paramsJson: canonicalString({ decks: state.decks }),
              resultJson: JSON.stringify({
                playerCards: state.playerCards, dealerCards: state.dealerCards,
                playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards),
                outcome, multiplier,
              }),
              serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed,
              nonce: round.nonce, algoVersion: round.algoVersion,
            },
          });
          await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });
          const bal = await getBalance(prisma, user.id);
          return {
            action: 'reveal_dealer_bj', finished: true, outcome, multiplier, payout,
            playerCards: state.playerCards, dealerCards: state.dealerCards,
            playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards),
            balance: bal,
          };
        }

        // ─── Insurance / No Insurance ─────────────────────────
        if (action === 'insurance' || action === 'no_insurance') {
          if (!state.insuranceAvailable || state.insuranceDecided) {
            return reply.status(400).send({ error: 'Insurance not available' });
          }
          state.insuranceDecided = true;
          state.insuranceAvailable = false;

          if (action === 'insurance') {
            const cost = Math.floor(state.wager / 2);
            const bal = await getBalance(prisma, user.id);
            if (bal < cost) return reply.status(400).send({ error: 'Insufficient balance for insurance' });
            await appendLedger(prisma, user.id, 'BET_WAGER', cost, null, null);
            state.insuranceBet = cost;
          }

          // Check dealer blackjack
          if (isBlackjack(state.dealerCards)) {
            const insPay = state.insuranceBet > 0 ? state.insuranceBet * 3 : 0;
            if (insPay > 0) await appendLedger(prisma, user.id, 'BET_PAYOUT', insPay, null, null);
            const { outcome, multiplier } = resolveHand(state.playerCards, state.dealerCards);
            state.finished = true; state.outcome = outcome;
            const handPay = Math.floor(state.wager * multiplier);
            if (handPay > 0) await appendLedger(prisma, user.id, 'BET_PAYOUT', handPay, null, null);
            const totalPay = insPay + handPay;
            await prisma.bet.create({
              data: {
                userId: user.id, gameId: 'blackjack', wager: state.wager + state.insuranceBet,
                payout: totalPay, profit: totalPay - state.wager - state.insuranceBet,
                paramsJson: canonicalString({ decks: state.decks }),
                resultJson: JSON.stringify({ playerCards: state.playerCards, dealerCards: state.dealerCards, playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards), outcome, multiplier, insurancePaid: state.insuranceBet > 0 }),
                serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed, nonce: round.nonce, algoVersion: round.algoVersion,
              },
            });
            await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });
            const bal = await getBalance(prisma, user.id);
            return { action, finished: true, outcome, multiplier, payout: totalPay, insurancePaid: state.insuranceBet > 0, playerCards: state.playerCards, dealerCards: state.dealerCards, playerTotal: handTotal(state.playerCards), dealerTotal: handTotal(state.dealerCards), balance: bal };
          }

          // No dealer BJ → insurance lost, continue
          const canSplit = state.playerCards.length === 2 && state.playerCards[0].value === state.playerCards[1].value && !state.isSplit;
          await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
          const bal = await getBalance(prisma, user.id);
          return { action, finished: false, insuranceLost: state.insuranceBet > 0, playerCards: state.playerCards, dealerCards: [state.dealerCards[0], { rank: '?', suit: '?', value: 0 }], playerTotal: handTotal(state.playerCards), dealerShowing: handTotal([state.dealerCards[0]]), balance: bal, wager: state.wager, canSplit };
        }

        // ─── Stand ────────────────────────────────────────────
        if (action === 'stand') {
          try { return await finishBlackjack(user.id); }
          catch (e: unknown) { return reply.status(400).send({ error: (e as Error).message }); }
        }

        // ─── Split ────────────────────────────────────────────
        if (action === 'split') {
          if (state.isSplit) return reply.status(400).send({ error: 'Already split' });
          if (state.playerCards.length !== 2 || state.playerCards[0].value !== state.playerCards[1].value) {
            return reply.status(400).send({ error: 'Cannot split — need two cards of same value' });
          }
          const bal = await getBalance(prisma, user.id);
          if (bal < state.wager) return reply.status(400).send({ error: 'Insufficient balance to split' });
          await appendLedger(prisma, user.id, 'BET_WAGER', state.wager, null, null);

          state.hand2Cards = [state.playerCards.pop()!];
          state.hand2Wager = state.wager;
          state.isSplit = true; state.activeHand = 0;
          state.playerCards.push(state.deck[state.deckIdx++]);
          state.hand2Cards.push(state.deck[state.deckIdx++]);

          const h1 = handTotal(state.playerCards);
          if (h1 === 21) {
            state.activeHand = 1;
            const h2 = handTotal(state.hand2Cards);
            if (h2 === 21) { return saveThenFinish(); }
          }

          await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
          const nb = await getBalance(prisma, user.id);
          return {
            action: 'split', finished: false, isSplit: true, activeHand: state.activeHand,
            playerCards: state.playerCards, hand2Cards: state.hand2Cards,
            dealerCards: [state.dealerCards[0], { rank: '?', suit: '?', value: 0 }],
            playerTotal: handTotal(state.playerCards), hand2Total: handTotal(state.hand2Cards),
            dealerShowing: handTotal([state.dealerCards[0]]), balance: nb, wager: state.wager,
          };
        }

        // ─── Hit / Double ─────────────────────────────────────
        if (action === 'hit' || action === 'double') {
          const isH2 = state.isSplit && state.activeHand === 1;
          const cards = isH2 ? state.hand2Cards : state.playerCards;
          const hw = isH2 ? state.hand2Wager : state.wager;

          if (action === 'double') {
            if (cards.length !== 2) return reply.status(400).send({ error: 'Can only double on initial 2 cards' });
            if (isH2 ? state.hand2Doubled : state.doubled) return reply.status(400).send({ error: 'Already doubled' });
            const bal = await getBalance(prisma, user.id);
            if (bal < hw) return reply.status(400).send({ error: 'Insufficient balance to double' });
            await appendLedger(prisma, user.id, 'BET_WAGER', hw, null, null);
            if (isH2) { state.hand2Wager *= 2; state.hand2Doubled = true; }
            else { state.wager *= 2; state.doubled = true; }
          }

          cards.push(state.deck[state.deckIdx++]);
          const total = handTotal(cards);

          // Bust
          if (total > 21) {
            if (state.isSplit && state.activeHand === 0) {
              state.activeHand = 1;
              await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
              const h2 = handTotal(state.hand2Cards);
              if (h2 === 21) return resolveBlackjack(user.id);
              const bal = await getBalance(prisma, user.id);
              return { action: 'hit', finished: false, isSplit: true, activeHand: 1, hand1Bust: true, playerCards: state.playerCards, hand2Cards: state.hand2Cards, dealerCards: [state.dealerCards[0], { rank: '?', suit: '?', value: 0 }], playerTotal: total, hand2Total: h2, dealerShowing: handTotal([state.dealerCards[0]]), balance: bal, wager: state.wager };
            }
            if (state.isSplit) {
              await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
              return resolveBlackjack(user.id);
            }
            // Non-split bust
            state.finished = true; state.outcome = 'bust';
            const tw = state.wager + state.insuranceBet;
            await prisma.bet.create({
              data: { userId: user.id, gameId: 'blackjack', wager: tw, payout: 0, profit: -tw, paramsJson: canonicalString({ decks: state.decks }), resultJson: JSON.stringify({ playerCards: state.playerCards, dealerCards: state.dealerCards, playerTotal: total, dealerTotal: handTotal(state.dealerCards), outcome: 'bust', multiplier: 0 }), serverSeedHash: serverSeedHash(round.serverSeed), clientSeed: round.clientSeed, nonce: round.nonce, algoVersion: round.algoVersion },
            });
            await prisma.gameRound.delete({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } } });
            const balance = await getBalance(prisma, user.id);
            return { action: 'hit', finished: true, outcome: 'bust', multiplier: 0, payout: 0, playerCards: state.playerCards, dealerCards: state.dealerCards, playerTotal: total, dealerTotal: handTotal(state.dealerCards), balance };
          }

          // Double or 21 → auto-stand / finish
          if (action === 'double' || total === 21) {
            return saveThenFinish();
          }

          // Continue
          await prisma.gameRound.update({ where: { userId_gameId: { userId: user.id, gameId: 'blackjack' } }, data: { stateJson: JSON.stringify(state) } });
          const balance = await getBalance(prisma, user.id);
          return {
            action: 'hit', finished: false,
            playerCards: state.playerCards,
            ...(state.isSplit ? { isSplit: true, activeHand: state.activeHand, hand2Cards: state.hand2Cards, hand2Total: handTotal(state.hand2Cards) } : {}),
            dealerCards: [state.dealerCards[0], { rank: '?', suit: '?', value: 0 }],
            playerTotal: handTotal(state.playerCards), dealerShowing: handTotal([state.dealerCards[0]]),
            balance, wager: isH2 ? state.hand2Wager : state.wager,
          };
        }

        return reply.status(400).send({ error: 'Invalid action (hit, stand, double, split, insurance, no_insurance)' });
      }

      return reply.status(400).send({ error: 'Only mines and blackjack support moves' });
    });
  });

  // ─── Dedicated cashout endpoint ───────────────────────────────────
  fastify.post<{ Body: { gameId: string } }>('/api/cashout', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    return withUserLock(user.id, async () => {
      try { return await minesCashout(user.id); }
      catch (e: unknown) { return reply.status(400).send({ error: (e as Error).message }); }
    });
  });
}
