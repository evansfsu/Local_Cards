import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { getSessionUser } from '../auth.js';
import { playDice } from '../games/dice.js';
import { generateMinesPositions } from '../games/mines.js';
import { playRoulette, type RouletteParams } from '../games/roulette.js';
import { shuffleDeck, dealInitial, type BlackjackParams } from '../games/blackjack.js';
import { serverSeedHash, getAlgoVersion } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';

const prisma = new PrismaClient();

function betToPayload(b: { id: string; userId: string; gameId: string; paramsJson: string; wager: number; payout: number; profit: number; serverSeedHash: string; clientSeed: string; nonce: number; algoVersion: string; resultJson: string; createdAt: Date }) {
  return {
    betId: b.id,
    userId: b.userId,
    gameId: b.gameId,
    canonicalParams: b.paramsJson,
    wager: b.wager,
    payout: b.payout,
    profit: b.profit,
    serverSeedHash: b.serverSeedHash,
    clientSeed: b.clientSeed,
    nonce: b.nonce,
    algoVersion: b.algoVersion,
    resultJson: b.resultJson,
    createdAt: b.createdAt,
  };
}

export default async function auditRoutes(fastify: FastifyInstance) {
  /** Public: game bet limits (for display on player games) */
  fastify.get('/api/limits', async (_req, _reply) => {
    const limits = await prisma.gameLimit.findMany({ orderBy: { gameId: 'asc' } });
    return { limits: limits.map((l) => ({ gameId: l.gameId, minBet: l.minBet, maxBet: l.maxBet })) };
  });

  /** All bets (or filtered). Query: limit, gameId (dice|mines|roulette|blackjack) */
  fastify.get('/api/audit/feed', async (req, _reply) => {
    const query = (req.query as { limit?: string; gameId?: string }) ?? {};
    const limitStr = query.limit ?? '50';
    const gameIdStr = typeof query.gameId === 'string' ? query.gameId.trim() : '';
    const take = Math.min(parseInt(limitStr, 10) || 50, 200);
    const where = gameIdStr ? { gameId: gameIdStr } : {};
    const bets = await prisma.bet.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { bets: bets.map(betToPayload) };
  });

  /** Public: aggregate betting stats and hash chain tip */
  fastify.get('/api/audit/stats', async (req, _reply) => {
    const query = (req.query as { gameId?: string; since?: string }) ?? {};
    const gameIdStr = typeof query.gameId === 'string' ? query.gameId.trim() : '';
    const sinceStr = typeof query.since === 'string' ? query.since.trim() : '';
    const where: { gameId?: string; createdAt?: { gte: Date } } = {};
    if (gameIdStr) where.gameId = gameIdStr;
    if (sinceStr) {
      const since = new Date(sinceStr);
      if (!isNaN(since.getTime())) where.createdAt = { gte: since };
    }

    const [overall, byGame, lastLedger] = await Promise.all([
      prisma.bet.aggregate({
        where,
        _count: { id: true },
        _sum: { wager: true, payout: true },
      }),
      prisma.bet.groupBy({
        by: ['gameId'],
        where,
        _count: { id: true },
        _sum: { wager: true, payout: true },
      }),
      prisma.walletLedger.findFirst({
        orderBy: { createdAt: 'desc' },
        select: { hash: true, prevHash: true, createdAt: true, id: true },
      }),
    ]);

    const totalBets = overall._count.id ?? 0;
    const totalWagered = overall._sum.wager ?? 0;
    const totalPaidOut = overall._sum.payout ?? 0;
    const rtpByGame: Record<string, { bets: number; wagered: number; paidOut: number; rtpPct: number }> = {};
    for (const g of byGame) {
      const wagered = g._sum.wager ?? 0;
      const paidOut = g._sum.payout ?? 0;
      rtpByGame[g.gameId] = {
        bets: g._count.id ?? 0,
        wagered,
        paidOut,
        rtpPct: wagered > 0 ? Math.round((paidOut / wagered) * 10000) / 100 : 0,
      };
    }

    return {
      totalBets,
      totalWagered,
      totalPaidOut,
      rtpPct: totalWagered > 0 ? Math.round((totalPaidOut / totalWagered) * 10000) / 100 : 0,
      rtpByGame,
      hashChainTip: lastLedger
        ? { hash: lastLedger.hash, prevHash: lastLedger.prevHash, id: lastLedger.id, createdAt: lastLedger.createdAt }
        : null,
    };
  });

  /** Current user's bets only (requires auth) */
  fastify.get('/api/audit/my-bets', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const query = (req.query as { limit?: string; gameId?: string }) ?? {};
    const limitStr = query.limit ?? '50';
    const gameIdStr = typeof query.gameId === 'string' ? query.gameId.trim() : '';
    const take = Math.min(parseInt(limitStr, 10) || 50, 200);
    const where: { userId: string; gameId?: string } = { userId: user.id };
    if (gameIdStr) where.gameId = gameIdStr;
    const bets = await prisma.bet.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { bets: bets.map(betToPayload) };
  });

  fastify.post<{
    Body: {
      gameId: string;
      serverSeed: string;
      clientSeed: string;
      nonce: number;
      canonicalParams: string;
      algoVersion: string;
    };
  }>('/api/audit/verify', async (req, reply) => {
    const { gameId, serverSeed, clientSeed, nonce, canonicalParams } = req.body ?? {};
    if (!gameId || !serverSeed || !clientSeed || nonce == null || !canonicalParams) {
      return reply.status(400).send({ error: 'gameId, serverSeed, clientSeed, nonce, canonicalParams required' });
    }
    const computedHash = serverSeedHash(serverSeed);

    if (gameId === 'dice') {
      const params = JSON.parse(canonicalParams) as { target: number; over: boolean };
      const { result, win, multiplier } = playDice(serverSeed, clientSeed, nonce, params);
      return { gameId: 'dice', serverSeedHash: computedHash, recomputed: { result, win, multiplier }, canonicalParams };
    }

    if (gameId === 'mines') {
      const params = JSON.parse(canonicalParams) as { gridSize: number; mineCount: number };
      const minePositions = generateMinesPositions(serverSeed, clientSeed, nonce, params);
      return { gameId: 'mines', serverSeedHash: computedHash, recomputed: { minePositions }, canonicalParams };
    }

    if (gameId === 'roulette') {
      const params = JSON.parse(canonicalParams) as RouletteParams;
      const { result, color, win, multiplier } = playRoulette(serverSeed, clientSeed, nonce, params);
      return { gameId: 'roulette', serverSeedHash: computedHash, recomputed: { result, color, win, multiplier }, canonicalParams };
    }

    if (gameId === 'blackjack') {
      const params = JSON.parse(canonicalParams) as BlackjackParams;
      const deck = shuffleDeck(serverSeed, clientSeed, nonce, params);
      const { playerCards, dealerCards } = dealInitial(deck);
      return {
        gameId: 'blackjack', serverSeedHash: computedHash,
        recomputed: { deckOrder: deck.slice(0, 20).map(c => `${c.rank}${c.suit}`), playerInitial: playerCards, dealerInitial: dealerCards },
        canonicalParams,
      };
    }

    return reply.status(400).send({ error: 'Unsupported gameId for verification' });
  });

  /** Public: test vectors for each game (fixed inputs → computed outcome for algorithm verification) */
  fastify.get('/api/audit/test-vectors', async (_req, _reply) => {
    const algoVersion = getAlgoVersion();
    const seed = '0000000000000000000000000000000000000000000000000000000000000001';
    const clientSeed = 'test-vector';

    const diceParams = { target: 50, over: true };
    const diceCanonical = canonicalString(diceParams);
    const diceOutcome = playDice(seed, clientSeed, 0, diceParams);

    const minesParams = { gridSize: 3, mineCount: 2 };
    const minesCanonical = canonicalString(minesParams);
    const minesPositions = generateMinesPositions(seed, clientSeed, 0, minesParams);

    const rouletteParams = { betType: 'red' as const };
    const rouletteCanonical = canonicalString(rouletteParams);
    const rouletteOutcome = playRoulette(seed, clientSeed, 0, rouletteParams);

    const blackjackParams = { decks: 6 };
    const blackjackCanonical = canonicalString(blackjackParams);
    const blackjackDeck = shuffleDeck(seed, clientSeed, 0, blackjackParams);
    const blackjackInitial = dealInitial(blackjackDeck);

    return {
      algoVersion,
      vectors: [
        {
          gameId: 'dice',
          serverSeed: seed,
          clientSeed,
          nonce: 0,
          canonicalParams: diceCanonical,
          expectedOutcome: diceOutcome,
        },
        {
          gameId: 'mines',
          serverSeed: seed,
          clientSeed,
          nonce: 0,
          canonicalParams: minesCanonical,
          expectedOutcome: { minePositions: minesPositions },
        },
        {
          gameId: 'roulette',
          serverSeed: seed,
          clientSeed,
          nonce: 0,
          canonicalParams: rouletteCanonical,
          expectedOutcome: rouletteOutcome,
        },
        {
          gameId: 'blackjack',
          serverSeed: seed,
          clientSeed,
          nonce: 0,
          canonicalParams: blackjackCanonical,
          expectedOutcome: {
            deckOrder: blackjackDeck.slice(0, 20).map((c) => `${c.rank}${c.suit}`),
            playerInitial: blackjackInitial.playerCards,
            dealerInitial: blackjackInitial.dealerCards,
          },
        },
      ],
    };
  });
}
