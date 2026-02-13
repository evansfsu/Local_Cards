import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import authRoutes from './routes/auth.js';
import playerRoutes from './routes/player.js';
import adminRoutes from './routes/admin.js';
import betRoutes from './routes/bet.js';
import auditRoutes from './routes/audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const fastify = Fastify({ logger: true });

async function main() {
  // @fastify/session requires secret >= 32 chars
  const secret = process.env.SESSION_SECRET || 'local-lab-secret-key-for-research-only-32c';

  await fastify.register(cookie);
  const useSecureCookie = process.env.USE_HTTPS === '1' || process.env.NODE_ENV === 'production';
  await fastify.register(session, {
    secret,
    cookie: { secure: useSecureCookie, path: '/', maxAge: 24 * 60 * 60 * 1000 },
    saveUninitialized: false,
  });

  // ─── API routes ──────────────────────────────────
  await fastify.register(authRoutes);
  await fastify.register(playerRoutes);
  await fastify.register(adminRoutes);
  await fastify.register(betRoutes);
  await fastify.register(auditRoutes);

  // ─── Static frontend (built output) ──────────────
  const dist = path.join(__dirname, '..', 'web-dist');
  if (fs.existsSync(dist)) {
    await fastify.register(fastifyStatic, { root: dist, prefix: '/', wildcard: false, index: false });
    // SPA fallback — serve index.html for known client routes
    for (const route of ['/', '/player', '/admin', '/audit', '/transparency', '/login']) {
      fastify.get(route, (_, reply) => {
        if (route === '/') return reply.redirect('/player');
        return reply.sendFile('index.html');
      });
    }
  } else {
    fastify.get('/', (_, reply) => reply.send({ message: 'API is running. Build the frontend: cd web && npm run build' }));
  }

  const port = Number(process.env.PORT) || 3000;
  await fastify.listen({ port, host: '0.0.0.0' });
  console.log(`\n  Local Casino Lab running at http://localhost:${port}\n  Routes: /player  /admin  /audit\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
