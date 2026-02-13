import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, type BetRow, type LedgerEntry } from './api';
import { useAuth } from './Layout';

type Tab = 'all' | 'mine';

const GAME_OPTIONS = [
  { value: '', label: 'All games' },
  { value: 'dice', label: 'Dice' },
  { value: 'mines', label: 'Mines' },
  { value: 'roulette', label: 'Roulette' },
  { value: 'blackjack', label: 'Blackjack' },
];

export default function Audit() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('all');
  const [gameFilter, setGameFilter] = useState('');
  const [limit, setLimit] = useState(50);
  const [bets, setBets] = useState<BetRow[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<{ betId: string; data: string } | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(true);

  const loadBets = useCallback(() => {
    const params = { limit, gameId: gameFilter || undefined };
    const promise = tab === 'mine' ? api.auditMyBets(params) : api.auditFeed(params);
    setError('');
    promise.then((r) => setBets(r.bets)).catch((e) => setError(e.message));
  }, [tab, limit, gameFilter]);

  const loadLedger = useCallback(() => {
    if (!user) return;
    api.playerLedger(50).then((r) => setLedger(r.entries)).catch(() => {});
  }, [user]);

  useEffect(() => { loadBets(); }, [loadBets]);
  useEffect(() => { loadLedger(); }, [loadLedger]);

  if (error && bets.length === 0) return <div className="text-accent-red py-12 text-center">{error}</div>;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-text-primary">Provably Fair Audit</h1>
        <p className="text-text-secondary text-sm mt-1">
          Every bet is verifiable. Use the revealed server seed to recompute any outcome independently.
          {' '}<Link to="/transparency" className="text-accent-cyan hover:underline">Transparency</Link> — public stats, formulas, test vectors.
        </p>
      </div>

      {/* ── How it works (expandable) ───────────────────────────── */}
      <div className="card overflow-hidden">
        <button type="button" onClick={() => setShowHowItWorks((v) => !v)}
          className="w-full px-5 py-3 flex items-center justify-between text-left border-b border-casino-border bg-casino-input/30 hover:bg-casino-hover/30 transition">
          <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">How provably fair works</h3>
          <span className="text-text-muted">{showHowItWorks ? '▼' : '▶'}</span>
        </button>
        {showHowItWorks && (
          <div className="p-5 space-y-4 text-sm text-text-muted">
            <section>
              <h4 className="text-text-secondary font-semibold mb-1">1. Commitment (before any bet)</h4>
              <p>The server generates a random <span className="text-accent-cyan">server seed</span> and stores only its SHA-256 hash. You see the hash; the raw seed stays hidden until the admin rotates it. That way the house cannot change the seed after seeing your bet.</p>
            </section>
            <section>
              <h4 className="text-text-secondary font-semibold mb-1">2. Inputs for each bet</h4>
              <p>Every outcome is derived from: <code className="text-text-secondary text-xs bg-casino-input px-1 rounded">HMAC-SHA256(serverSeed, clientSeed:nonce:gameId:canonicalParams:algoVersion)</code>. Your <strong>client seed</strong> (you can change it in Games), the <strong>nonce</strong> (increments per bet), and the <strong>game + params</strong> are all part of the input. The result is turned into game-specific randomness (dice number, roulette pocket, deck order, etc.).</p>
            </section>
            <section>
              <h4 className="text-text-secondary font-semibold mb-1">3. Reveal and verify</h4>
              <p>When an admin rotates the server seed, the <em>previous</em> server seed is revealed. On this page, paste that seed into the Verify panel for any bet. The recomputed hash must match the stored commitment, and the recomputed outcome must match the bet result. You can do this in a spreadsheet or script using the same algorithm.</p>
            </section>
            <section>
              <h4 className="text-text-secondary font-semibold mb-1">Why it matters</h4>
              <p>You get a cryptographically binding record: the house committed to a seed before your bet, and the outcome is a deterministic function of that seed and your choices. No hidden tweaks, no “house override” after the fact.</p>
            </section>
          </div>
        )}
      </div>

      {/* ── Tabs + filters ─────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg overflow-hidden border border-casino-border">
          <button type="button"
            onClick={() => setTab('all')}
            className={`px-4 py-2 text-sm font-medium transition ${tab === 'all' ? 'bg-accent-cyan/20 text-accent-cyan' : 'bg-casino-input/50 text-text-secondary hover:text-text-primary'}`}>
            All bets
          </button>
          {user && (
            <button type="button"
              onClick={() => setTab('mine')}
              className={`px-4 py-2 text-sm font-medium transition ${tab === 'mine' ? 'bg-accent-cyan/20 text-accent-cyan' : 'bg-casino-input/50 text-text-secondary hover:text-text-primary'}`}>
              My bets
            </button>
          )}
        </div>
        <select className="input w-auto text-sm" value={gameFilter} onChange={(e) => setGameFilter(e.target.value)} aria-label="Filter by game">
          {GAME_OPTIONS.map((o) => <option key={o.value || 'all'} value={o.value}>{o.label}</option>)}
        </select>
        <select className="input w-auto text-sm" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {[20, 50, 100, 200].map((n) => <option key={n} value={n}>{n} rows</option>)}
        </select>
        <button type="button" onClick={() => loadBets()} className="btn-ghost text-sm">Refresh</button>
      </div>

      {/* ── Bets table ─────────────────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-casino-border flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">
            {tab === 'mine' ? 'Your bet history' : 'Recent bets (site-wide)'}
          </h2>
          <p className="text-[10px] text-text-muted">
            {tab === 'mine' ? 'Only your account' : 'All users. Use “My bets” for only your bets.'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-text-muted border-b border-casino-border bg-casino-input/50 text-xs uppercase tracking-wider">
                <th className="px-4 py-3">Game</th>
                <th className="px-4 py-3 text-right">Wager</th>
                <th className="px-4 py-3 text-right">Payout</th>
                <th className="px-4 py-3 text-right">Profit</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Nonce</th>
                <th className="px-4 py-3">Server Hash</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {bets.map((b) => {
                const isWin = (b.payout ?? 0) > 0;
                const isExpanded = expandedId === b.betId;
                const profit = b.profit != null ? b.profit : (b.payout ?? 0) - b.wager;
                return (
                  <tr key={b.betId} className="border-b border-casino-border/30 hover:bg-casino-hover/30 transition group">
                    <td className="px-4 py-3">
                      <span className={`badge ${b.gameId === 'dice' ? 'badge-cyan' : b.gameId === 'mines' ? 'bg-accent-amber/15 text-accent-amber' : b.gameId === 'roulette' ? 'bg-accent-green/15 text-accent-green' : 'bg-accent-purple/15 text-accent-purple'}`}>
                        {b.gameId}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">${(b.wager / 100).toFixed(2)}</td>
                    <td className={`px-4 py-3 text-right font-mono font-semibold ${isWin ? 'text-accent-green' : 'text-accent-red'}`}>
                      {isWin ? '+' : ''}${((b.payout ?? 0) / 100).toFixed(2)}
                    </td>
                    <td className={`px-4 py-3 text-right font-mono text-xs ${profit >= 0 ? 'text-accent-green' : 'text-accent-red'}`}>
                      {profit >= 0 ? '+' : ''}${(profit / 100).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-text-muted text-xs">
                      {b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-text-muted">{b.nonce}</td>
                    <td className="px-4 py-3 font-mono text-xs text-text-muted max-w-[100px] truncate" title={b.serverSeedHash}>
                      {b.serverSeedHash.slice(0, 12)}…
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button"
                        onClick={() => setExpandedId(isExpanded ? null : b.betId)}
                        className="text-accent-cyan hover:text-accent-cyan/80 text-xs font-semibold transition">
                        {isExpanded ? 'Close' : 'Verify'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {bets.length === 0 && <p className="p-6 text-center text-text-muted text-sm">No bets match the filters.</p>}
      </div>

      {/* ── Verify panel ───────────────────────────────────────── */}
      {expandedId && (() => {
        const bet = bets.find((b) => b.betId === expandedId);
        if (!bet) return null;
        return <VerifyPanel key={bet.betId} bet={bet} onResult={(data) => setVerifyResult({ betId: bet.betId, data })} />;
      })()}

      {verifyResult && (
        <div className="card p-5 border-accent-green/20 animate-slide-up">
          <h3 className="text-sm font-semibold text-accent-green mb-2">Recomputed Outcome</h3>
          <pre className="text-xs text-text-secondary bg-casino-input rounded-lg p-4 overflow-auto font-mono">{verifyResult.data}</pre>
        </div>
      )}

      {/* ── My transactions (wallet history) ────────────────────── */}
      {user && ledger.length > 0 && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-casino-border">
            <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">My transaction history</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-text-muted border-b border-casino-border bg-casino-input/50 text-xs uppercase tracking-wider">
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
                    <td className="px-4 py-2 text-text-muted text-xs">{new Date(e.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function VerifyPanel({ bet, onResult }: { bet: BetRow; onResult: (data: string) => void }) {
  const [seed, setSeed] = useState('');
  const [loading, setLoading] = useState(false);

  const verify = async () => {
    if (!seed.trim()) return;
    setLoading(true);
    try {
      const res = await api.auditVerify({
        gameId: bet.gameId,
        serverSeed: seed.trim(),
        clientSeed: bet.clientSeed,
        nonce: bet.nonce,
        canonicalParams: bet.canonicalParams,
        algoVersion: bet.algoVersion,
      });
      const lines = [
        `Server Seed Hash: ${(res as { serverSeedHash?: string }).serverSeedHash}`,
        `Expected Hash:    ${bet.serverSeedHash}`,
        `Match:            ${(res as { serverSeedHash?: string }).serverSeedHash === bet.serverSeedHash ? '✅ YES' : '❌ NO'}`,
        '',
        `Recomputed: ${JSON.stringify(res.recomputed, null, 2)}`,
        '',
        `Original:   ${bet.resultJson}`,
      ];
      onResult(lines.join('\n'));
    } catch (e) {
      onResult(`Error: ${(e as Error).message}`);
    }
    setLoading(false);
  };

  return (
    <div className="card p-5 border-accent-cyan/20 animate-slide-up space-y-3">
      <div className="flex items-center gap-3">
        <span className="badge badge-cyan">{bet.gameId}</span>
        <span className="text-text-muted text-xs">Nonce {bet.nonce}</span>
        <span className="text-text-muted text-xs font-mono">{bet.serverSeedHash.slice(0, 20)}…</span>
      </div>
      <div className="flex gap-2">
        <input className="input flex-1 font-mono text-xs" value={seed}
          onChange={(e) => setSeed(e.target.value)}
          placeholder="Paste revealed server seed (hex)" />
        <button type="button" onClick={verify} disabled={loading || !seed.trim()} className="btn-primary">
          {loading ? '...' : 'Verify'}
        </button>
      </div>
      <div className="text-xs text-text-muted grid grid-cols-2 gap-x-4 gap-y-1">
        <span>Client Seed: <code className="text-text-secondary">{bet.clientSeed}</code></span>
        <span>Algo: <code className="text-text-secondary">{bet.algoVersion}</code></span>
        <span className="col-span-2">Params: <code className="text-text-secondary break-all">{bet.canonicalParams}</code></span>
      </div>
    </div>
  );
}
