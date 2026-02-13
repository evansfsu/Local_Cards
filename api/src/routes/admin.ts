import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { getSessionUser, requireAuth } from '../auth.js';
import { getBalance, appendLedger } from '../lib/ledger.js';
import { serverSeedHash, randomServerSeed, getAlgoVersion } from '../lib/rng.js';

const prisma = new PrismaClient();

export default async function adminRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuth('ADMIN_OR_CASHIER'));

  fastify.post<{
    Body: { userId: string; amount: number; reason: string };
  }>('/api/admin/credit', async (req, reply) => {
    const admin = getSessionUser(req);
    const { userId, amount, reason } = req.body ?? {};
    if (!userId || amount == null || amount <= 0 || !reason?.trim()) {
      return reply.status(400).send({ error: 'userId, amount (positive), and reason required' });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return reply.status(404).send({ error: 'User not found' });
    await appendLedger(prisma, userId, 'ADMIN_CREDIT', Math.floor(amount), reason.trim(), admin?.id ?? null);
    const balance = await getBalance(prisma, userId);
    return { ok: true, balance };
  });

  fastify.post<{
    Body: { userId: string; amount: number; reason: string };
  }>('/api/admin/debit', async (req, reply) => {
    const admin = getSessionUser(req);
    const { userId, amount, reason } = req.body ?? {};
    if (!userId || amount == null || amount <= 0 || !reason?.trim()) {
      return reply.status(400).send({ error: 'userId, amount (positive), and reason required' });
    }
    const balance = await getBalance(prisma, userId);
    if (balance < amount) return reply.status(400).send({ error: 'Insufficient balance' });
    await appendLedger(prisma, userId, 'ADMIN_DEBIT', Math.floor(amount), reason.trim(), admin?.id ?? null);
    const newBalance = await getBalance(prisma, userId);
    return { ok: true, balance: newBalance };
  });

  fastify.post('/api/admin/seed/rotate', async (req, reply) => {
    const { userId } = (req.body as { userId?: string }) ?? {};
    const targetUserId = userId ?? (getSessionUser(req)?.id);
    if (!targetUserId) return reply.status(400).send({ error: 'userId required' });
    const pf = await prisma.provablyFairState.findUnique({ where: { userId: targetUserId } });
    if (!pf) return reply.status(404).send({ error: 'No provably fair state' });
    const oldSeed = pf.serverSeed;
    const newSeed = randomServerSeed();
    await prisma.provablyFairState.update({
      where: { userId: targetUserId },
      data: {
        serverSeed: newSeed,
        serverSeedHash: serverSeedHash(newSeed),
        nonce: 0,
        algoVersion: getAlgoVersion(),
      },
    });
    return { revealed: { serverSeed: oldSeed, serverSeedHash: serverSeedHash(oldSeed) }, ok: true };
  });

  fastify.get('/api/admin/users', async (req, reply) => {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, role: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const withBalance = await Promise.all(
      users.map(async (u) => ({ ...u, balance: await getBalance(prisma, u.id) }))
    );
    return { users: withBalance };
  });

  fastify.get('/api/admin/ledger', async (req, reply) => {
    const { userId, limit = '100' } = (req.query as { userId?: string; limit?: string }) ?? {};
    const take = Math.min(parseInt(limit, 10) || 100, 500);
    const entries = await prisma.walletLedger.findMany({
      where: userId ? { userId } : undefined,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { entries };
  });

  fastify.get('/api/admin/bets', async (req, reply) => {
    const { userId, limit = '50' } = (req.query as { userId?: string; limit?: string }) ?? {};
    const take = Math.min(parseInt(limit, 10) || 50, 200);
    const bets = await prisma.bet.findMany({
      where: userId ? { userId } : undefined,
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { bets };
  });

  /** Game bet limits — get all */
  fastify.get('/api/admin/limits', async (_req, reply) => {
    const limits = await prisma.gameLimit.findMany({ orderBy: { gameId: 'asc' } });
    return { limits };
  });

  /** Game bet limits — set one (upsert). Body: gameId, minBet (cents), maxBet (cents). */
  fastify.post<{
    Body: { gameId: string; minBet: number; maxBet: number };
  }>('/api/admin/limits', {
    schema: {
      body: {
        type: 'object',
        required: ['gameId', 'minBet', 'maxBet'],
        properties: {
          gameId: { type: 'string', enum: ['dice', 'mines', 'roulette', 'blackjack'] },
          minBet: { type: 'number' },
          maxBet: { type: 'number' },
        },
      },
    },
  }, async (req, reply) => {
    const body = req.body;
    const gameId = body.gameId;
    const min = Math.max(0, Math.floor(Number(body.minBet) ?? 0));
    const max = Math.max(min, Math.floor(Number(body.maxBet) ?? 0));
    const row = await prisma.gameLimit.upsert({
      where: { gameId },
      update: { minBet: min, maxBet: max },
      create: { gameId, minBet: min, maxBet: max },
    });
    return { ok: true, limit: { gameId: row.gameId, minBet: row.minBet, maxBet: row.maxBet } };
  });
}
