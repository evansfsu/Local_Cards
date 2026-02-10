import { useEffect, useState } from 'react';
import { api, type BetRow } from './api';

export default function Audit() {
  const [bets, setBets] = useState<BetRow[]>([]);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<{ betId: string; data: string } | null>(null);

  const load = () => api.auditFeed().then((r) => setBets(r.bets)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  if (error) return <div className="text-accent-red py-12 text-center">{error}</div>;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-text-primary">Provably Fair Audit</h1>
        <p className="text-text-secondary text-sm mt-1">
          Every bet is verifiable. Enter the revealed server seed to recompute the outcome independently.
        </p>
      </div>

      {/* ── Bets table ───────────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-text-muted border-b border-casino-border bg-casino-input/50 text-xs uppercase tracking-wider">
                <th className="px-4 py-3">Game</th>
                <th className="px-4 py-3 text-right">Wager</th>
                <th className="px-4 py-3 text-right">Payout</th>
                <th className="px-4 py-3">Nonce</th>
                <th className="px-4 py-3">Server Hash</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {bets.map((b) => {
                const isWin = b.payout > 0;
                const isExpanded = expandedId === b.betId;
                return (
                  <tr key={b.betId} className="border-b border-casino-border/30 hover:bg-casino-hover/30 transition group">
                    <td className="px-4 py-3">
                      <span className={`badge ${b.gameId === 'dice' ? 'badge-cyan' : 'bg-accent-purple/15 text-accent-purple'}`}>
                        {b.gameId}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">${(b.wager / 100).toFixed(2)}</td>
                    <td className={`px-4 py-3 text-right font-mono font-semibold ${isWin ? 'text-accent-green' : 'text-accent-red'}`}>
                      {isWin ? '+' : ''}${(b.payout / 100).toFixed(2)}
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
      </div>

      {/* ── Verify panel ─────────────────────────────────── */}
      {expandedId && (() => {
        const bet = bets.find((b) => b.betId === expandedId);
        if (!bet) return null;
        return <VerifyPanel key={bet.betId} bet={bet} onResult={(data) => setVerifyResult({ betId: bet.betId, data })} />;
      })()}

      {/* ── Verification result ──────────────────────────── */}
      {verifyResult && (
        <div className="card p-5 border-accent-green/20 animate-slide-up">
          <h3 className="text-sm font-semibold text-accent-green mb-2">Recomputed Outcome</h3>
          <pre className="text-xs text-text-secondary bg-casino-input rounded-lg p-4 overflow-auto font-mono">{verifyResult.data}</pre>
        </div>
      )}

      {/* ── Info ─────────────────────────────────────────── */}
      <div className="card p-5 space-y-3">
        <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">How verification works</h3>
        <ol className="text-xs text-text-muted space-y-1.5 list-decimal list-inside">
          <li>Before betting, the server commits a <span className="text-accent-cyan">server seed hash</span> (SHA-256).</li>
          <li>Each bet uses: <code className="text-text-secondary">HMAC-SHA256(serverSeed, clientSeed:nonce:gameId:params:algoVersion)</code></li>
          <li>After seed rotation, the admin reveals the old server seed.</li>
          <li>Anyone can recompute the hash (must match the commitment) and replay all bets deterministically.</li>
        </ol>
      </div>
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
        <span className="col-span-2">Params: <code className="text-text-secondary">{bet.canonicalParams}</code></span>
      </div>
    </div>
  );
}
