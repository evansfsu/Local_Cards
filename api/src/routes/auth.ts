import { FastifyInstance } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { verifyPin, getSessionUser } from '../auth.js';

const prisma = new PrismaClient();

export default async function authRoutes(fastify: FastifyInstance) {
  fastify.post<{ Body: { username: string; pin: string } }>('/api/login', async (req, reply) => {
    const { username, pin } = req.body ?? {};
    if (!username || !pin) return reply.status(400).send({ error: 'username and pin required' });
    const user = await prisma.user.findUnique({ where: { username } });
    if (!user || !(await verifyPin(pin, user.pinHash))) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }
    req.session.user = { id: user.id, username: user.username, role: user.role };
    return { user: { id: user.id, username: user.username, role: user.role } };
  });

  fastify.post('/api/logout', async (req, reply) => {
    if (req.session) req.session.destroy();
    reply.clearCookie('sessionId', { path: '/' });
    return { ok: true };
  });

  fastify.get('/api/me', async (req, reply) => {
    const user = getSessionUser(req);
    if (!user) return reply.status(401).send({ error: 'Not authenticated' });
    return { user };
  });
}
