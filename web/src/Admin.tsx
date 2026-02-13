import { useEffect, useState, useCallback } from 'react';
import { api, type AdminUser } from './api';
import { useAuth } from './Layout';

export default function Admin() {
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [ledger, setLedger] = useState<{ id: string; userId: string; type: string; amount: number; reason: string | null; createdAt: string }[]>([]);
  const [error, setError] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [amount, setAmount] = useState('10.00');
  const [reason, setReason] = useState('Demo credit');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [revealedSeed, setRevealedSeed] = useState<{ serverSeed: string; serverSeedHash: string } | null>(null);
  const [limits, setLimits] = useState<{ id: number; gameId: string; minBet: number; maxBet: number }[]>([]);
  const [limitEdits, setLimitEdits] = useState<Record<string, { min: string; max: string }>>({});

  const load = useCallback(() => {
    api.adminUsers().then((r) => setUsers(r.users)).catch((e) => setError(e.message));
    api.adminLedger().then((r) => setLedger(r.entries.slice(0, 20))).catch(() => {});
    api.adminLimits().then((r) => {
      setLimits(r.limits);
      const edits: Record<string, { min: string; max: string }> = {};
      r.limits.forEach((l) => { edits[l.gameId] = { min: (l.minBet / 100).toFixed(2), max: (l.maxBet / 100).toFixed(2) }; });
      setLimitEdits(edits);
    }).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  if (error && users.length === 0) return <NeedAdmin error={error} />;
  if (!user || (user.role !== 'ADMIN' && user.role !== 'CASHIER')) return <NeedAdmin error="Admin access required." />;

  const doCredit = async () => {
    if (!selectedUserId) return;
    setLoading(true); setMessage('');
    try {
      const cents = Math.max(1, Math.round(parseFloat(amount || '0') * 100));
      const res = await api.adminCredit(selectedUserId, cents, reason.trim() || 'Credit');
      setMessage(`Credited! New balance: $${(res.balance / 100).toFixed(2)}`);
      load();
    } catch (e) { setMessage(`Error: ${(e as Error).message}`); }
    setLoading(false);
  };

  const doDebit = async () => {
    if (!selectedUserId) return;
    setLoading(true); setMessage('');
    try {
      const cents = Math.max(1, Math.round(parseFloat(amount || '0') * 100));
      const res = await api.adminDebit(selectedUserId, cents, reason.trim() || 'Debit');
      setMessage(`Debited! New balance: $${(res.balance / 100).toFixed(2)}`);
      load();
    } catch (e) { setMessage(`Error: ${(e as Error).message}`); }
    setLoading(false);
  };

  const rotateSeed = async (userId: string) => {
    setLoading(true); setRevealedSeed(null);
    try {
      const res = await api.adminSeedRotate(userId);
      setRevealedSeed(res.revealed);
    } catch (e) { setMessage(`Error: ${(e as Error).message}`); }
    setLoading(false);
  };

  const getEditForGame = (gameId: string) => {
    const limit = limits.find((l) => l.gameId === gameId);
    const defaultMin = ((limit?.minBet ?? 50) / 100).toFixed(2);
    const defaultMax = ((limit?.maxBet ?? 10000) / 100).toFixed(2);
    return limitEdits[gameId] ?? { min: defaultMin, max: defaultMax };
  };

  const saveLimit = async (gameId: string) => {
    const ed = getEditForGame(gameId);
    const minCents = Math.max(0, Math.round(parseFloat(ed.min || '0') * 100));
    const maxCents = Math.max(minCents, Math.round(parseFloat(ed.max || '0') * 100));
    setLoading(true); setMessage('');
    try {
      const res = await api.adminSetLimit(gameId, minCents, maxCents);
      setMessage(`Limits for ${gameId} updated.`);
      if (res.limit) {
        const L = res.limit;
        setLimits((prev) => {
          const next = prev.filter((l) => l.gameId !== L.gameId);
          next.push({ id: 0, gameId: L.gameId, minBet: L.minBet, maxBet: L.maxBet });
          return next.sort((a, b) => a.gameId.localeCompare(b.gameId));
        });
        setLimitEdits((prev) => ({
          ...prev,
          [gameId]: { min: (L.minBet / 100).toFixed(2), max: (L.maxBet / 100).toFixed(2) },
        }));
      }
      load();
    } catch (e) { setMessage(`Error: ${(e as Error).message}`); }
    setLoading(false);
  };

  const GAME_IDS = ['dice', 'mines', 'roulette', 'blackjack'];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <h1 className="text-xl font-bold text-text-primary">Admin / Cashier Panel</h1>

      {/* ── Game bet limits ───────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-casino-border">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Game bet limits</h2>
          <p className="text-xs text-text-muted mt-0.5">Min/max wager per game (in $). Leave empty to use defaults; set both to enforce.</p>
        </div>
        <div className="p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {GAME_IDS.map((gameId) => {
              const ed = getEditForGame(gameId);
              return (
                <div key={gameId} className="bg-casino-input/30 rounded-lg p-4 border border-casino-border">
                  <p className="text-sm font-semibold text-text-primary capitalize mb-3">{gameId}</p>
                  <div className="space-y-2">
                    <div>
                      <label className="text-[10px] text-text-muted uppercase">Min ($)</label>
                      <input type="text" className="input w-full text-sm" value={ed.min}
                        onChange={(e) => setLimitEdits((prev) => {
                          const limit = limits.find((l) => l.gameId === gameId);
                          const base = prev[gameId] ?? { min: ((limit?.minBet ?? 50) / 100).toFixed(2), max: ((limit?.maxBet ?? 10000) / 100).toFixed(2) };
                          return { ...prev, [gameId]: { ...base, min: e.target.value } };
                        })} />
                    </div>
                    <div>
                      <label className="text-[10px] text-text-muted uppercase">Max ($)</label>
                      <input type="text" className="input w-full text-sm" value={ed.max}
                        onChange={(e) => setLimitEdits((prev) => {
                          const limit = limits.find((l) => l.gameId === gameId);
                          const base = prev[gameId] ?? { min: ((limit?.minBet ?? 50) / 100).toFixed(2), max: ((limit?.maxBet ?? 10000) / 100).toFixed(2) };
                          return { ...prev, [gameId]: { ...base, max: e.target.value } };
                        })} />
                    </div>
                    <button type="button" onClick={() => saveLimit(gameId)} disabled={loading}
                      className="btn-primary w-full text-xs py-1.5">
                      Save
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Users table ──────────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-casino-border">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Users</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-text-muted border-b border-casino-border bg-casino-input/50">
                <th className="px-5 py-2.5">User</th>
                <th className="px-5 py-2.5">Role</th>
                <th className="px-5 py-2.5 text-right">Balance</th>
                <th className="px-5 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-casino-border/50 hover:bg-casino-hover/50 transition">
                  <td className="px-5 py-3 font-medium">{u.username}</td>
                  <td className="px-5 py-3">
                    <span className={`badge ${u.role === 'ADMIN' ? 'badge-cyan' : u.role === 'CASHIER' ? 'bg-accent-amber/15 text-accent-amber' : 'badge-green'}`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-accent-green font-semibold">${(u.balance / 100).toFixed(2)}</td>
                  <td className="px-5 py-3 flex gap-2">
                    <button type="button" className="text-accent-cyan hover:underline text-xs"
                      onClick={() => { setSelectedUserId(u.id); }}>Select</button>
                    <button type="button" className="text-accent-amber hover:underline text-xs"
                      onClick={() => rotateSeed(u.id)}>Rotate seed</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Credit / Debit form ──────────────────────────── */}
      <div className="card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Credit / Debit</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="label">User</label>
            <select className="input w-full" value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
              <option value="">Select user</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.username}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Amount ($)</label>
            <input type="text" className="input w-full" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Reason</label>
            <input className="input w-full" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={doCredit} disabled={loading || !selectedUserId} className="btn-green flex-1">Credit</button>
            <button type="button" onClick={doDebit} disabled={loading || !selectedUserId} className="btn-red flex-1">Debit</button>
          </div>
        </div>
        {message && (
          <p className={`text-sm ${message.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>{message}</p>
        )}
      </div>

      {/* ── Revealed seed ────────────────────────────────── */}
      {revealedSeed && (
        <div className="card p-5 space-y-2 border-accent-amber/20">
          <h3 className="text-sm font-semibold text-accent-amber">Revealed Server Seed</h3>
          <p className="text-xs text-text-muted">Give this to the player so they can verify past bets on the Audit page.</p>
          <div className="bg-casino-input rounded-lg p-3 font-mono text-xs break-all">
            <p><span className="text-text-muted">Seed:</span> <span className="text-accent-cyan">{revealedSeed.serverSeed}</span></p>
            <p><span className="text-text-muted">Hash:</span> <span className="text-text-secondary">{revealedSeed.serverSeedHash}</span></p>
          </div>
        </div>
      )}

      {/* ── Recent ledger ────────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-casino-border">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Recent ledger entries</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-text-muted border-b border-casino-border bg-casino-input/50">
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2 text-right">Amount</th>
                <th className="px-4 py-2">Reason</th>
                <th className="px-4 py-2">Time</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((e) => (
                <tr key={e.id} className="border-b border-casino-border/30">
                  <td className="px-4 py-2">
                    <span className={`badge ${e.type.includes('CREDIT') || e.type.includes('PAYOUT') ? 'badge-green' : 'badge-red'}`}>
                      {e.type}
                    </span>
                  </td>
                  <td className={`px-4 py-2 text-right font-mono font-semibold ${e.type.includes('CREDIT') || e.type.includes('PAYOUT') ? 'text-accent-green' : 'text-accent-red'}`}>
                    {e.type.includes('CREDIT') || e.type.includes('PAYOUT') ? '+' : '-'}${(e.amount / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-2 text-text-muted">{e.reason ?? '—'}</td>
                  <td className="px-4 py-2 text-text-muted">{new Date(e.createdAt).toLocaleTimeString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function NeedAdmin({ error }: { error: string }) {
  return (
    <div className="text-center py-20">
      <p className="text-text-secondary text-lg mb-2">Admin access required</p>
      <p className="text-text-muted text-sm mb-4">{error}</p>
      <a href="/login" className="btn-primary inline-block">Sign in as admin</a>
    </div>
  );
}
