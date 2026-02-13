import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { getSessionUser, requireAuth } from '../auth.js';
import { getBalance } from '../lib/ledger.js';
import { getAlgoVersion, serverSeedHash, randomServerSeed } from '../lib/rng.js';

const prisma = new PrismaClient();

async function getOrCreatePfState(userId: string) {
  let pf = await prisma.provablyFairState.findUnique({ where: { userId: userId } });
  if (!pf) {
    const serverSeed = randomServerSeed();
    pf = await prisma.provablyFairState.create({
      data: {
        userId,
        serverSeedHash: serverSeedHash(serverSeed),
        serverSeed,
        clientSeed: randomServerSeed().slice(0, 16),
        nonce: 0,
        algoVersion: getAlgoVersion(),
      },
    });
  }
  return pf;
}

export default async function playerRoutes(fastify: FastifyInstance) {
  fastify.addHook('preHandler', requireAuth());

  fastify.get('/api/player/state', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const balance = await getBalance(prisma, user.id);
    const pf = await getOrCreatePfState(user.id);
    return {
      balance,
      serverSeedHash: pf.serverSeedHash,
      clientSeed: pf.clientSeed,
      nonce: pf.nonce,
      algoVersion: pf.algoVersion,
    };
  });

  fastify.post<{ Body: { clientSeed: string } }>('/api/player/client-seed', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const clientSeed = String(req.body?.clientSeed ?? '').slice(0, 64) || undefined;
    if (!clientSeed) return reply.status(400).send({ error: 'clientSeed required' });
    await prisma.provablyFairState.update({
      where: { userId: user.id },
      data: { clientSeed },
    });
    return { ok: true };
  });

  /** Current user's wallet/transaction history */
  fastify.get('/api/player/ledger', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    const { limit = '50' } = (req.query as { limit?: string }) ?? {};
    const take = Math.min(parseInt(limit, 10) || 50, 200);
    const entries = await prisma.walletLedger.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { entries: entries.map((e) => ({ id: e.id, type: e.type, amount: e.amount, reason: e.reason, createdAt: e.createdAt })) };
  });
}
