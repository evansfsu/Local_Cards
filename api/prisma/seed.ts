import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomServerSeed, serverSeedHash, getAlgoVersion } from '../src/lib/rng.js';

const prisma = new PrismaClient();

async function main() {
  const pinHash = await bcrypt.hash('1234', 10);
  const adminHash = await bcrypt.hash('admin', 10);

  const player = await prisma.user.upsert({
    where: { username: 'player' },
    update: {},
    create: { username: 'player', pinHash, role: 'PLAYER' },
  });

  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: { username: 'admin', pinHash: adminHash, role: 'ADMIN' },
  });

  const serverSeed = randomServerSeed();
  await prisma.provablyFairState.upsert({
    where: { userId: player.id },
    update: {},
    create: {
      userId: player.id,
      serverSeedHash: serverSeedHash(serverSeed),
      serverSeed,
      clientSeed: 'default-client-seed',
      nonce: 0,
      algoVersion: getAlgoVersion(),
    },
  });

  console.log('Seeded: player (PIN 1234), admin (password: admin)');
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
