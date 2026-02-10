import bcrypt from 'bcryptjs';
import { FastifyRequest, FastifyReply } from 'fastify';

const SALT_ROUNDS = 10;

export async function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, SALT_ROUNDS);
}

export async function verifyPin(pin: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pin, hash);
}

export type SessionUser = { id: string; username: string; role: string };

declare module 'fastify' {
  interface Session {
    user?: SessionUser;
  }
}

export function requireAuth(role?: 'PLAYER' | 'ADMIN' | 'CASHIER' | 'ADMIN_OR_CASHIER') {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = req.session?.user;
    if (!user) {
      return reply.status(401).send({ error: 'Not authenticated' });
    }
    if (role === 'ADMIN_OR_CASHIER') {
      if (user.role !== 'ADMIN' && user.role !== 'CASHIER') return reply.status(403).send({ error: 'Forbidden' });
      return;
    }
    if (role && user.role !== role) return reply.status(403).send({ error: 'Forbidden' });
  };
}

export function getSessionUser(req: FastifyRequest): SessionUser | null {
  return req.session?.user ?? null;
}
