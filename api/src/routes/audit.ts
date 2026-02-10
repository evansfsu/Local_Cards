import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { playDice } from '../games/dice.js';
import { generateMinesPositions } from '../games/mines.js';
import { playRoulette, type RouletteParams } from '../games/roulette.js';
import { shuffleDeck, dealInitial, type BlackjackParams } from '../games/blackjack.js';
import { serverSeedHash } from '../lib/rng.js';

const prisma = new PrismaClient();

export default async function auditRoutes(fastify: FastifyInstance) {
  fastify.get('/api/audit/feed', async (req, _reply) => {
    const { limit = '30' } = (req.query as { limit?: string }) ?? {};
    const take = Math.min(parseInt(limit, 10) || 30, 100);
    const bets = await prisma.bet.findMany({
      orderBy: { createdAt: 'desc' },
      take,
    });
    const payloads = bets.map((b) => ({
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
    }));
    return { bets: payloads };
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
}
