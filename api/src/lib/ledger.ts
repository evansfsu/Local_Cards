import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

const LEDGER_TYPES = ['ADMIN_CREDIT', 'ADMIN_DEBIT', 'BET_WAGER', 'BET_PAYOUT'] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

export function ledgerHash(prevHash: string | null, entry: { id: string; userId: string; type: string; amount: number; reason: string | null; actorAdminId: string | null; createdAt: Date }): string {
  const payload = JSON.stringify({
    id: entry.id,
    userId: entry.userId,
    type: entry.type,
    amount: entry.amount,
    reason: entry.reason,
    actorAdminId: entry.actorAdminId,
    createdAt: entry.createdAt.toISOString(),
    prevHash,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export async function getBalance(prisma: PrismaClient, userId: string): Promise<number> {
  const rows = await prisma.walletLedger.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
  });
  let balance = 0;
  for (const row of rows) {
    if (row.type === 'ADMIN_CREDIT' || row.type === 'BET_PAYOUT') balance += row.amount;
    else balance -= row.amount;
  }
  return balance;
}

export async function appendLedger(
  prisma: PrismaClient,
  userId: string,
  type: LedgerType,
  amount: number,
  reason: string | null,
  actorAdminId: string | null
): Promise<{ id: string; hash: string }> {
  const last = await prisma.walletLedger.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  const prevHash = last?.hash ?? null;
  const id = crypto.randomBytes(12).toString('hex');
  const createdAt = new Date();
  const hash = ledgerHash(prevHash, { id, userId, type, amount, reason, actorAdminId, createdAt });
  await prisma.walletLedger.create({
    data: { id, userId, type, amount, reason, actorAdminId, prevHash, hash, createdAt },
  });
  return { id, hash };
}
