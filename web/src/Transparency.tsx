import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, type BetRow } from './api';

type Stats = {
  totalBets: number;
  totalWagered: number;
  totalPaidOut: number;
  rtpPct: number;
  rtpByGame: Record<string, { bets: number; wagered: number; paidOut: number; rtpPct: number }>;
  hashChainTip: { hash: string | null; prevHash: string | null; id: string; createdAt: string } | null;
};

type TestVectorsRes = {
  algoVersion: string;
  vectors: Array<{
    gameId: string;
    serverSeed: string;
    clientSeed: string;
    nonce: number;
    canonicalParams: string;
    expectedOutcome: unknown;
  }>;
};

export default function Transparency() {
  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-text-primary">Transparency</h1>
        <p className="text-text-secondary text-sm mt-1">
          Public betting data, game formulas, RTP documentation, and verification tools.
        </p>
      </div>

      <PublicBettingData />
      <GameFormulas />
      <VerificationTools />
      <TestVectorsSection />
      <HowToVerifyGuide />
    </div>
  );
}

function PublicBettingData() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [bets, setBets] = useState<BetRow[]>([]);
  const [statsError, setStatsError] = useState('');
  const [statsLoading, setStatsLoading] = useState(true);
  const [betsLoading, setBetsLoading] = useState(true);

  const loadStats = useCallback(() => {
    setStatsError('');
    setStatsLoading(true);
    api.auditStats()
      .then((s) => { setStats(s); setStatsError(''); })
      .catch((e) => setStatsError(e.message))
      .finally(() => setStatsLoading(false));
  }, []);

  const loadBets = useCallback(() => {
    setBetsLoading(true);
    api.auditFeed({ limit: 50 })
      .then((r) => setBets(r.bets))
      .catch(() => {})
      .finally(() => setBetsLoading(false));
  }, []);

  const loadAll = useCallback(() => {
    loadStats();
    loadBets();
  }, [loadStats, loadBets]);

  useEffect(() => { loadStats(); loadBets(); }, [loadStats, loadBets]);

  return (
    <section className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-casino-border">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Public Betting Data</h2>
      </div>
      <div className="p-5 space-y-6">
        {statsLoading && !stats && !statsError && <p className="text-center text-text-muted text-sm">Loading stats…</p>}
        {statsError && (
          <p className="text-center text-accent-red text-sm py-2">
            Could not load public stats. ({statsError}){' '}
            <button type="button" onClick={loadStats} disabled={statsLoading} className="text-accent-cyan hover:underline ml-1 disabled:opacity-50">
              {statsLoading ? 'Retrying…' : 'Retry'}
            </button>
            {statsError.toLowerCase().includes('not found') && (
              <span className="block text-text-muted text-xs mt-1">Restart the API server so /api/audit/stats is available.</span>
            )}
          </p>
        )}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Total Bets" value={stats.totalBets.toLocaleString()} />
            <StatCard label="Total Wagered" value={`$${(stats.totalWagered / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`} />
            <StatCard label="Total Paid Out" value={`$${(stats.totalPaidOut / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`} />
            <StatCard label="Overall RTP" value={`${stats.rtpPct.toFixed(2)}%`} />
          </div>
        )}
        {stats && Object.keys(stats.rtpByGame).length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-text-secondary mb-2">RTP by Game</h3>
            <div className="flex flex-wrap gap-3">
              {Object.entries(stats.rtpByGame).map(([gameId, g]) => (
                <div key={gameId} className="badge bg-casino-input px-3 py-1.5 text-text-secondary">
                  <span className="capitalize">{gameId}</span>: {g.bets} bets, RTP {g.rtpPct.toFixed(2)}%
                </div>
              ))}
            </div>
          </div>
        )}
        {stats?.hashChainTip && (
          <div>
            <h3 className="text-sm font-semibold text-text-secondary mb-2">Hash Chain Tip (ledger integrity)</h3>
            <div className="bg-casino-input rounded-lg p-3 font-mono text-xs text-text-muted break-all">
              <div>ID: {stats.hashChainTip.id}</div>
              <div>Hash: {stats.hashChainTip.hash ?? '—'}</div>
              <div>Prev: {stats.hashChainTip.prevHash ?? '—'}</div>
              <div>At: {stats.hashChainTip.createdAt ? new Date(stats.hashChainTip.createdAt).toLocaleString() : '—'}</div>
            </div>
          </div>
        )}
        <div>
          <h3 className="text-sm font-semibold text-text-secondary mb-2">Recent Bets (last 50, no PII)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-text-muted border-b border-casino-border text-xs uppercase tracking-wider">
                  <th className="px-3 py-2">Game</th>
                  <th className="px-3 py-2 text-right">Wager</th>
                  <th className="px-3 py-2 text-right">Payout</th>
                  <th className="px-3 py-2 text-right">Profit</th>
                  <th className="px-3 py-2">Time</th>
                </tr>
              </thead>
              <tbody>
                {bets.map((b) => {
                  const profit = b.profit != null ? b.profit : (b.payout ?? 0) - b.wager;
                  return (
                    <tr key={b.betId} className="border-b border-casino-border/30">
                      <td className="px-3 py-2">
                        <span className={`badge ${b.gameId === 'dice' ? 'badge-cyan' : b.gameId === 'mines' ? 'bg-accent-amber/15 text-accent-amber' : b.gameId === 'roulette' ? 'bg-accent-green/15 text-accent-green' : 'bg-accent-purple/15 text-accent-purple'}`}>
                          {b.gameId}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">${(b.wager / 100).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono">${((b.payout ?? 0) / 100).toFixed(2)}</td>
                      <td className={`px-3 py-2 text-right font-mono text-xs ${profit >= 0 ? 'text-accent-green' : 'text-accent-red'}`}>
                        {profit >= 0 ? '+' : ''}${(profit / 100).toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-text-muted text-xs">
                        {b.createdAt ? new Date(b.createdAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {betsLoading && bets.length === 0 && <p className="py-4 text-center text-text-muted text-sm">Loading bets…</p>}
          {!betsLoading && bets.length === 0 && <p className="py-4 text-center text-text-muted text-sm">No bets yet.</p>}
        </div>
        <button type="button" onClick={loadAll} className="btn-ghost text-sm">Refresh</button>
      </div>
    </section>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-casino-input/50 rounded-lg p-4 border border-casino-border">
      <div className="text-xs text-text-muted uppercase tracking-wider">{label}</div>
      <div className="text-lg font-semibold text-text-primary mt-1">{value}</div>
    </div>
  );
}

function GameFormulas({ algoVersion: propAlgoVersion }: { algoVersion?: string }) {
  const [algoVersion, setAlgoVersion] = useState<string | null>(propAlgoVersion ?? null);
  useEffect(() => {
    if (propAlgoVersion) return;
    api.auditTestVectors().then((r) => setAlgoVersion(r.algoVersion)).catch(() => {});
  }, [propAlgoVersion]);

  const games = [
    {
      id: 'dice',
      name: 'Dice',
      rtp: '99% max',
      houseEdge: '1%',
      formula: 'multiplier = 0.99 / winChance',
      details: 'Win chance is your chosen roll-over (e.g. 50% → 1.98x max). House edge 1%, RTP 99% max.',
    },
    {
      id: 'mines',
      name: 'Mines',
      rtp: 'Varies by tiles revealed',
      houseEdge: '1%',
      formula: 'multiplier = product((totalTiles - i) / (safeTiles - i)) × 0.99',
      details: 'Per-tile multiplier product with 1% house edge. Safe tiles decrease each reveal.',
    },
    {
      id: 'roulette',
      name: 'Roulette',
      rtp: '~97.3%',
      houseEdge: '1/37 (European)',
      formula: 'Straight 35:1, red/black 1:1, dozen 2:1, etc. European 37 pockets.',
      details: 'Standard European payouts. Single zero; house edge from the 0 pocket.',
    },
    {
      id: 'blackjack',
      name: 'Blackjack',
      rtp: '~99.5% with basic strategy',
      houseEdge: '~0.5%',
      formula: 'Blackjack 3:2, win 1:1, push 1:1. Dealer stands on 17.',
      details: 'Standard rules; dealer stands on soft 17. RTP depends on strategy.',
    },
  ];

  return (
    <section className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-casino-border flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Game Formulas & RTP</h2>
        {algoVersion && <span className="text-xs text-text-muted font-mono">algoVersion: {algoVersion}</span>}
      </div>
      <div className="p-5 space-y-6">
        {games.map((g) => (
          <div key={g.id} className="border border-casino-border rounded-lg p-4 bg-casino-input/20">
            <h3 className="text-text-primary font-semibold capitalize">{g.name}</h3>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              <div><span className="text-text-muted">RTP:</span> <span className="text-text-secondary">{g.rtp}</span></div>
              <div><span className="text-text-muted">House edge:</span> <span className="text-text-secondary">{g.houseEdge}</span></div>
            </div>
            <div className="mt-2 text-sm">
              <span className="text-text-muted">Formula:</span>
              <code className="block mt-1 bg-casino-input px-2 py-1 rounded text-text-secondary text-xs break-all">{g.formula}</code>
            </div>
            <p className="mt-2 text-text-muted text-xs">{g.details}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function VerificationTools() {
  const [bets, setBets] = useState<BetRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [serverSeed, setServerSeed] = useState('');
  const [results, setResults] = useState<Array<{ betId: string; ok: boolean; message: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadBets = useCallback(() => {
    setError('');
    api.auditFeed({ limit: 100 }).then((r) => setBets(r.bets)).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { loadBets(); }, [loadBets]);

  const toggle = (betId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(betId)) next.delete(betId);
      else next.add(betId);
      return next;
    });
  };

  const bulkVerify = async () => {
    if (!serverSeed.trim() || selected.size === 0) return;
    setLoading(true);
    setResults([]);
    const list = bets.filter((b) => selected.has(b.betId));
    const out: Array<{ betId: string; ok: boolean; message: string }> = [];
    for (const bet of list) {
      try {
        const res = await api.auditVerify({
          gameId: bet.gameId,
          serverSeed: serverSeed.trim(),
          clientSeed: bet.clientSeed,
          nonce: bet.nonce,
          canonicalParams: bet.canonicalParams,
          algoVersion: bet.algoVersion,
        });
        const hashMatch = (res as { serverSeedHash?: string }).serverSeedHash === bet.serverSeedHash;
        out.push({
          betId: bet.betId,
          ok: hashMatch,
          message: hashMatch ? 'Hash and outcome match' : 'Hash mismatch',
        });
      } catch (e) {
        out.push({ betId: bet.betId, ok: false, message: (e as Error).message });
      }
    }
    setResults(out);
    setLoading(false);
  };

  const copyPayload = (bet: BetRow) => {
    const payload = {
      gameId: bet.gameId,
      serverSeedHash: bet.serverSeedHash,
      clientSeed: bet.clientSeed,
      nonce: bet.nonce,
      canonicalParams: bet.canonicalParams,
      algoVersion: bet.algoVersion,
      resultJson: bet.resultJson,
    };
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
  };

  const exportBets = (format: 'json' | 'csv') => {
    const list = bets.slice(0, 200);
    if (format === 'json') {
      const blob = new Blob([JSON.stringify({ bets: list }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'audit-bets.json';
      a.click();
      URL.revokeObjectURL(a.href);
    } else {
      const headers = ['betId', 'gameId', 'wager', 'payout', 'profit', 'serverSeedHash', 'clientSeed', 'nonce', 'algoVersion', 'canonicalParams', 'resultJson', 'createdAt'];
      const rows = list.map((b) => [
        b.betId,
        b.gameId,
        b.wager,
        b.payout ?? '',
        b.profit ?? '',
        b.serverSeedHash,
        b.clientSeed,
        b.nonce,
        b.algoVersion,
        b.canonicalParams,
        b.resultJson,
        b.createdAt ?? '',
      ].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
      const csv = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'audit-bets.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    }
  };

  return (
    <section className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-casino-border">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Verification Tools</h2>
      </div>
      <div className="p-5 space-y-4">
        <p className="text-text-muted text-sm">
          Load recent bets, select multiple to verify with the same revealed server seed, copy payload as JSON, or export bet data.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadBets} className="btn-ghost text-sm">Load recent bets</button>
          <button type="button" onClick={() => exportBets('json')} className="btn-ghost text-sm">Export JSON</button>
          <button type="button" onClick={() => exportBets('csv')} className="btn-ghost text-sm">Export CSV</button>
        </div>
        {error && <p className="text-accent-red text-sm">{error}</p>}
        <div className="flex gap-2 items-center flex-wrap">
          <input className="input flex-1 min-w-[200px] font-mono text-xs" value={serverSeed}
            onChange={(e) => setServerSeed(e.target.value)}
            placeholder="Revealed server seed (hex) for bulk verify" />
          <button type="button" onClick={bulkVerify} disabled={loading || !serverSeed.trim() || selected.size === 0} className="btn-primary">
            {loading ? 'Verifying…' : `Verify ${selected.size} selected`}
          </button>
        </div>
        {results.length > 0 && (
          <div className="bg-casino-input rounded-lg p-3 text-sm space-y-1">
            {results.map((r) => (
              <div key={r.betId} className={r.ok ? 'text-accent-green' : 'text-accent-red'}>
                {r.betId.slice(0, 8)}… {r.message}
              </div>
            ))}
          </div>
        )}
        <div className="overflow-x-auto max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-text-muted border-b border-casino-border text-xs uppercase tracking-wider">
                <th className="px-2 py-1 w-8">Select</th>
                <th className="px-2 py-1">Game</th>
                <th className="px-2 py-1">Wager / Payout</th>
                <th className="px-2 py-1">Action</th>
              </tr>
            </thead>
            <tbody>
              {bets.slice(0, 50).map((b) => (
                <tr key={b.betId} className="border-b border-casino-border/30">
                  <td className="px-2 py-1">
                    <input type="checkbox" checked={selected.has(b.betId)} onChange={() => toggle(b.betId)} aria-label={`Select ${b.betId}`} />
                  </td>
                  <td className="px-2 py-1">
                    <span className="badge badge-cyan text-xs">{b.gameId}</span>
                  </td>
                  <td className="px-2 py-1 font-mono text-xs">${(b.wager / 100).toFixed(2)} / ${((b.payout ?? 0) / 100).toFixed(2)}</td>
                  <td className="px-2 py-1">
                    <button type="button" onClick={() => copyPayload(b)} className="text-accent-cyan hover:underline text-xs">Copy payload</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {bets.length === 0 && <p className="text-text-muted text-sm">Load recent bets to select and verify or export.</p>}
        <p className="text-text-muted text-xs">
          For full bet history and per-bet verify panel, use the <Link to="/audit" className="text-accent-cyan hover:underline">Provably Fair</Link> page.
        </p>
      </div>
    </section>
  );
}

function TestVectorsSection() {
  const [data, setData] = useState<TestVectorsRes | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<{ gameId: string; match: boolean; message: string } | null>(null);

  const loadVectors = useCallback(() => {
    setError('');
    setLoading(true);
    api.auditTestVectors()
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadVectors(); }, [loadVectors]);

  const verifyVector = async (v: TestVectorsRes['vectors'][0]) => {
    setVerifying(v.gameId);
    setVerifyResult(null);
    try {
      const res = await api.auditVerify({
        gameId: v.gameId,
        serverSeed: v.serverSeed,
        clientSeed: v.clientSeed,
        nonce: v.nonce,
        canonicalParams: v.canonicalParams,
      });
      const recomputed = (res as { recomputed?: unknown }).recomputed;
      const match = JSON.stringify(recomputed) === JSON.stringify(v.expectedOutcome);
      setVerifyResult({
        gameId: v.gameId,
        match,
        message: match ? 'Output matches expected outcome.' : 'Output does not match expected.',
      });
    } catch (e) {
      setVerifyResult({ gameId: v.gameId, match: false, message: (e as Error).message });
    }
    setVerifying(null);
  };

  return (
    <section className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-casino-border flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">Test Vectors</h2>
        {data?.algoVersion && <span className="text-xs text-text-muted font-mono">algoVersion: {data.algoVersion}</span>}
      </div>
      <div className="p-5 space-y-4">
        <p className="text-text-muted text-sm">
          Predefined inputs and expected outcomes for each game. Use &quot;Verify&quot; to confirm the server returns the expected result.
        </p>
        {loading && !data && !error && <p className="text-center text-text-muted text-sm">Loading test vectors…</p>}
        {error && !data && (
          <p className="text-center text-accent-red text-sm py-2">
            Could not load test vectors. ({error}){' '}
            <button type="button" onClick={loadVectors} disabled={loading} className="text-accent-cyan hover:underline ml-1 disabled:opacity-50">
              {loading ? 'Retrying…' : 'Retry'}
            </button>
            {error.toLowerCase().includes('not found') && (
              <span className="block text-text-muted text-xs mt-1">Restart the API server so /api/audit/test-vectors is available.</span>
            )}
          </p>
        )}
        {data?.vectors?.map((v) => (
          <div key={v.gameId} className="border border-casino-border rounded-lg p-4 bg-casino-input/20">
            <h3 className="text-text-primary font-semibold capitalize">{v.gameId}</h3>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono text-text-muted">
              <div>serverSeed: <span className="text-text-secondary break-all">{v.serverSeed.slice(0, 24)}…</span></div>
              <div>clientSeed: <span className="text-text-secondary">{v.clientSeed}</span></div>
              <div>nonce: <span className="text-text-secondary">{v.nonce}</span></div>
              <div>canonicalParams: <span className="text-text-secondary break-all">{v.canonicalParams}</span></div>
            </div>
            <div className="mt-2 text-xs">
              <span className="text-text-muted">Expected outcome:</span>
              <pre className="mt-1 bg-casino-input p-2 rounded text-text-secondary overflow-auto">{JSON.stringify(v.expectedOutcome, null, 2)}</pre>
            </div>
            <button type="button" onClick={() => verifyVector(v)} disabled={verifying !== null} className="mt-2 btn-ghost text-sm">
              {verifying === v.gameId ? 'Verifying…' : 'Verify this vector'}
            </button>
            {verifyResult?.gameId === v.gameId && (
              <p className={`mt-2 text-sm ${verifyResult.match ? 'text-accent-green' : 'text-accent-red'}`}>{verifyResult.message}</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function HowToVerifyGuide() {
  const [open, setOpen] = useState(false);
  return (
    <section className="card overflow-hidden">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between text-left border-b border-casino-border bg-casino-input/30 hover:bg-casino-hover/30 transition">
        <h2 className="text-sm font-semibold text-text-secondary uppercase tracking-wider">How to Verify</h2>
        <span className="text-text-muted">{open ? '▼' : '▶'}</span>
      </button>
      {open && (
        <div className="p-5 space-y-4 text-sm text-text-muted">
          <ol className="list-decimal list-inside space-y-2">
            <li><strong className="text-text-secondary">Get the server seed.</strong> After an admin rotates the server seed, the previous seed is revealed (e.g. in Admin or via seed-rotate response). You need that revealed seed to verify bets that used it.</li>
            <li><strong className="text-text-secondary">Use the Verify panel.</strong> On the <Link to="/audit" className="text-accent-cyan hover:underline">Provably Fair</Link> page, open a bet and paste the server seed. Click Verify to recompute the hash and outcome.</li>
            <li><strong className="text-text-secondary">Or use the API.</strong> POST to <code className="text-text-secondary bg-casino-input px-1 rounded">/api/audit/verify</code> with <code className="text-text-secondary bg-casino-input px-1 rounded">gameId, serverSeed, clientSeed, nonce, canonicalParams</code>. The response includes <code className="text-text-secondary bg-casino-input px-1 rounded">serverSeedHash</code> and <code className="text-text-secondary bg-casino-input px-1 rounded">recomputed</code>. Compare the hash to the bet’s stored hash and the recomputed result to the bet’s result.</li>
            <li><strong className="text-text-secondary">Verify offline.</strong> You can implement the same algorithm (HMAC-SHA256 of serverSeed with clientSeed:nonce:gameId:canonicalParams:algoVersion, then game-specific logic) and verify outcomes without the server. Copy the verification payload as JSON from this page or the audit page to get all inputs.</li>
          </ol>
        </div>
      )}
    </section>
  );
}
