import { useEffect, useState, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type PlayerState, type BlackjackCard, type RouletteBetResult } from './api';
import { useAuth } from './Layout';

type GameLimit = { gameId: string; minBet: number; maxBet: number };

const DEFAULT_LIMITS: GameLimit[] = [
  { gameId: 'dice', minBet: 50, maxBet: 10000 },
  { gameId: 'mines', minBet: 50, maxBet: 10000 },
  { gameId: 'roulette', minBet: 50, maxBet: 10000 },
  { gameId: 'blackjack', minBet: 50, maxBet: 10000 },
];

export default function Player() {
  const { user, reload } = useAuth();
  const [state, setState] = useState<PlayerState | null>(null);
  const [limits, setLimits] = useState<GameLimit[]>([]);
  const [error, setError] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const gameParam = searchParams.get('game');
  const game = (gameParam === 'dice' || gameParam === 'mines' || gameParam === 'roulette' || gameParam === 'blackjack')
    ? gameParam : 'dice';

  const load = useCallback(() => {
    api.playerState().then(setState).catch((e) => setError(e.message));
    api.getLimits().then((r) => setLimits(r.limits?.length ? r.limits : [])).catch(() => setLimits([]));
    reload();
  }, [reload]);

  useEffect(() => { load(); }, [load]);

  // Refetch limits when window gains focus (e.g. after admin changed limits in another tab)
  useEffect(() => {
    const onFocus = () => {
      api.getLimits().then((r) => r.limits?.length && setLimits(r.limits)).catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  if (!user) return <NeedLogin />;
  if (error && !state) return <div className="text-accent-red">Error: {error} — <a href="/login" className="text-accent-cyan hover:underline">Login</a></div>;
  if (!state) return <Loading />;

  const limitsByGame = (limits.length > 0 ? limits : DEFAULT_LIMITS).reduce(
    (acc, l) => { acc[l.gameId] = l; return acc; },
    {} as Record<string, GameLimit>
  );

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* ── Provably Fair Strip ──────────────────────────────── */}
      <div className="card p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-text-muted">Server Hash</span>
          <code className="text-accent-cyan font-mono bg-casino-input px-2 py-0.5 rounded">
            {state.serverSeedHash.slice(0, 16)}…
          </code>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-text-muted">Client Seed</span>
          <code className="text-text-secondary font-mono">{state.clientSeed}</code>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-text-muted">Nonce</span>
          <code className="text-text-secondary font-mono">{state.nonce}</code>
        </div>
      </div>

      {/* ── Game Tabs ────────────────────────────────────────── */}
      <div className="flex gap-2 flex-wrap">
        {(['dice', 'mines', 'roulette', 'blackjack'] as const).map((g) => (
          <button key={g} type="button"
            onClick={() => setSearchParams({ game: g })}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-150
              ${game === g
                ? 'bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/30 shadow-glow'
                : 'bg-casino-card border border-casino-border text-text-secondary hover:text-text-primary hover:border-casino-hover'}`}>
            {g === 'dice' ? '🎲 Dice' : g === 'mines' ? '💣 Mines' : g === 'roulette' ? '🎰 Roulette' : '🃏 Blackjack'}
          </button>
        ))}
      </div>

      {/* ── Game Panel ───────────────────────────────────────── */}
      {game === 'dice' && <DiceGame balance={state.balance} onUpdate={load} limit={limitsByGame.dice} />}
      {game === 'mines' && <MinesGame balance={state.balance} onUpdate={load} limit={limitsByGame.mines} />}
      {game === 'roulette' && <RouletteGame balance={state.balance} onUpdate={load} limit={limitsByGame.roulette} />}
      {game === 'blackjack' && <BlackjackGame balance={state.balance} onUpdate={load} limit={limitsByGame.blackjack} />}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   DICE GAME  (unchanged from prior)
   ═════════════════════════════════════════════════════════════════════ */
function LimitDisplay({ limit }: { limit?: GameLimit }) {
  if (!limit) return null;
  return (
    <div className="px-6 pt-3 pb-0">
      <p className="text-[10px] text-text-muted uppercase tracking-wider">
        Bet limit: ${(limit.minBet / 100).toFixed(2)} – ${(limit.maxBet / 100).toFixed(2)}
      </p>
    </div>
  );
}

function DiceGame({ balance, onUpdate, limit }: { balance: number; onUpdate: () => void; limit?: GameLimit }) {
  const [target, setTarget] = useState(50);
  const [over, setOver] = useState(true);
  const [wagerStr, setWagerStr] = useState('1.00');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ value: number; win: boolean; mult: number; payout: number } | null>(null);
  const [history, setHistory] = useState<{ value: number; win: boolean }[]>([]);
  const [markerValue, setMarkerValue] = useState<number | null>(null); // persists between rolls for sliding animation
  const [markerWin, setMarkerWin] = useState(false); // separate win state so marker color doesn't flash on new roll
  const lockRef = useRef(false);

  const wagerCents = Math.max(1, Math.round(parseFloat(wagerStr || '0') * 100));
  const winChance = over ? (100 - target) / 100 : target / 100;
  const multiplier = winChance > 0 ? 0.99 / winChance : 0;
  const minCents = limit?.minBet ?? 50;
  const maxCents = limit?.maxBet ?? 10000;
  const wagerInRange = wagerCents >= minCents && wagerCents <= maxCents;

  const roll = async () => {
    if (lockRef.current) return;
    lockRef.current = true;
    setLoading(true); setResult(null);
    // NOTE: markerValue and markerWin intentionally NOT cleared — keeps previous color while rolling
    try {
      const res = await api.bet('dice', wagerCents, { target, over });
      if (res.result) {
        const r = { value: res.result.result, win: res.result.win, mult: res.result.multiplier, payout: res.result.payout };
        setResult(r);
        setMarkerValue(r.value);
        setMarkerWin(r.win);
        setHistory((h) => [{ value: r.value, win: r.win }, ...h].slice(0, 20));
      }
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
    setTimeout(() => { lockRef.current = false; }, 200);
  };

  return (
    <div className="card overflow-hidden">
      <LimitDisplay limit={limit} />
      <div className="relative h-40 bg-gradient-to-b from-casino-input to-casino-card flex items-center justify-center">
        {result ? (
          <div className={`text-center animate-slide-up ${result.win ? 'text-accent-green' : 'text-accent-red'}`}>
            <p className="text-5xl font-extrabold tabular-nums">{result.value.toFixed(2)}</p>
            <p className="text-sm font-semibold mt-1">
              {result.win ? `WIN  ×${result.mult.toFixed(4)}  +$${(result.payout / 100).toFixed(2)}` : 'LOSS'}
            </p>
          </div>
        ) : (
          <p className="text-text-muted text-lg font-medium">Roll {over ? 'Over' : 'Under'} {target}</p>
        )}
        {history.length > 0 && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1">
            {history.slice(0, 12).map((h, i) => (
              <div key={i} className={`w-2 h-2 rounded-full ${h.win ? 'bg-accent-green' : 'bg-accent-red'}`} title={`${h.value}`} />
            ))}
          </div>
        )}
      </div>
      <div className="p-6 space-y-5">
        <div className="relative">
          <input type="range" min={0} max={100} step={1} value={target}
            onChange={(e) => setTarget(Math.max(1, Math.min(98, Number(e.target.value))))} className="w-full" />
          {/* Sliding result marker — persists and smoothly transitions between rolls */}
          {markerValue != null && (
            <div className="absolute pointer-events-none" style={{
              left: `${markerValue}%`,
              top: '-2px',
              transition: 'left 0.6s cubic-bezier(0.25, 0.8, 0.25, 1)',
              transform: 'translateX(-50%)',
            }}>
              {/* Downward-pointing triangle marker */}
              <div className="flex flex-col items-center">
                <div className={`text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded ${markerWin ? 'bg-accent-green text-white' : 'bg-accent-red text-white'}`}>
                  {markerValue.toFixed(2)}
                </div>
                <div className={`w-0 h-0 border-l-[5px] border-r-[5px] border-t-[6px] border-l-transparent border-r-transparent ${markerWin ? 'border-t-accent-green' : 'border-t-accent-red'}`} />
              </div>
            </div>
          )}
          <div className="flex justify-between text-xs text-text-muted mt-1">
            <span>0</span><span className="text-accent-cyan font-bold text-sm">{target}</span><span>100</span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="label">Direction</label>
            <div className="flex rounded-lg overflow-hidden border border-casino-border">
              <button type="button" onClick={() => setOver(true)}
                className={`flex-1 py-2 text-sm font-semibold transition ${over ? 'bg-accent-green/15 text-accent-green' : 'bg-casino-input text-text-muted'}`}>Over</button>
              <button type="button" onClick={() => setOver(false)}
                className={`flex-1 py-2 text-sm font-semibold transition ${!over ? 'bg-accent-red/15 text-accent-red' : 'bg-casino-input text-text-muted'}`}>Under</button>
            </div>
          </div>
          <div>
            <label className="label">Multiplier</label>
            <div className="input w-full text-center font-bold text-accent-amber">×{multiplier.toFixed(4)}</div>
          </div>
          <div>
            <label className="label">Win chance</label>
            <div className="input w-full text-center font-bold text-accent-cyan">{(winChance * 100).toFixed(2)}%</div>
          </div>
          <div>
            <label className="label">Wager ($)</label>
            <div className="flex">
              <span className="bg-casino-border px-2 flex items-center text-text-muted text-sm rounded-l-lg">$</span>
              <input type="text" className="input rounded-l-none flex-1 min-w-0" value={wagerStr}
                onChange={(e) => setWagerStr(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="flex gap-2 justify-center">
          {[0.5, 2].map((m) => (
            <button key={m} type="button" className="btn-ghost text-xs"
              onClick={() => setWagerStr((parseFloat(wagerStr || '0') * m).toFixed(2))}>{m < 1 ? '½' : '2×'}</button>
          ))}
          <button type="button" className="btn-ghost text-xs" onClick={() => setWagerStr((balance / 100).toFixed(2))}>Max</button>
          <button type="button" className="btn-ghost text-xs" onClick={() => setWagerStr('0.00')}>Clear</button>
        </div>
        {!wagerInRange && (
          <p className="text-accent-red text-xs">
            {wagerCents < minCents ? `Minimum bet $${(minCents / 100).toFixed(2)}` : `Maximum bet $${(maxCents / 100).toFixed(2)}`}
          </p>
        )}
        <button type="button" onClick={roll} disabled={loading || balance < wagerCents || !wagerInRange}
          className="btn-primary w-full py-3 text-base">
          {loading ? 'Rolling...' : `Roll ${over ? 'Over' : 'Under'} ${target}`}
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   MINES GAME  (unchanged from prior)
   ═════════════════════════════════════════════════════════════════════ */
type MinesRound = {
  gridSide: number; totalTiles: number; mineCount: number;
  revealed: Set<number>; mines: Set<number> | null;
  multiplier: number; nextPayout: number; wager: number;
  finished: boolean; won: boolean | null;
};

function MinesGame({ balance, onUpdate, limit }: { balance: number; onUpdate: () => void; limit?: GameLimit }) {
  const [gridSide, setGridSide] = useState(5);
  const [mineCount, setMineCount] = useState(3);
  const [wagerStr, setWagerStr] = useState('1.00');
  const [loading, setLoading] = useState(false);
  const [round, setRound] = useState<MinesRound | null>(null);
  const wagerCents = Math.max(1, Math.round(parseFloat(wagerStr || '0') * 100));
  const minCents = limit?.minBet ?? 50;
  const maxCents = limit?.maxBet ?? 10000;
  const wagerInRange = wagerCents >= minCents && wagerCents <= maxCents;
  const totalTiles = gridSide * gridSide;
  const displayGrid = round?.gridSide ?? gridSide;
  const displayTiles = displayGrid * displayGrid;

  const start = async () => {
    setLoading(true);
    // Reset round state but keep grid visible (don't set round to null)
    setRound(null);
    try {
      const res = await api.bet('mines', wagerCents, { gridSize: gridSide, mineCount });
      if (res.roundStarted) {
        setRound({ gridSide: res.gridSide ?? gridSide, totalTiles: res.totalTiles ?? totalTiles,
          mineCount: res.mineCount ?? mineCount, revealed: new Set(), mines: null,
          multiplier: 1, nextPayout: wagerCents, wager: wagerCents, finished: false, won: null });
      }
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  };
  const reveal = async (i: number) => {
    if (!round || round.finished || loading || round.revealed.has(i)) return;
    setLoading(true);
    try {
      const res = await api.gameMove('mines', i, false);
      setRound((r) => {
        if (!r) return r;
        const nr = new Set(r.revealed); nr.add(i);
        if (res.isMine) return { ...r, revealed: nr, mines: new Set(res.minePositions ?? []), finished: true, won: false };
        return { ...r, revealed: nr, multiplier: res.multiplier ?? r.multiplier, nextPayout: res.nextPayout ?? r.nextPayout };
      });
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  };
  const cashout = async () => {
    if (!round || round.finished || loading) return;
    setLoading(true);
    try {
      const res = await api.cashout('mines');
      setRound((r) => r ? { ...r, finished: true, won: true, mines: new Set(res.minePositions ?? []),
        multiplier: res.multiplier ?? r.multiplier, nextPayout: res.payout ?? r.nextPayout } : r);
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  };

  const newRound = () => {
    setRound(null); // clears round data but grid stays via displayGrid
  };

  const inPlay = round && !round.finished;
  const isFinished = round?.finished;

  return (
    <div className="card overflow-hidden">
      <LimitDisplay limit={limit} />
      {/* Status bar */}
      <div className={`px-6 py-3 flex items-center justify-between text-sm font-semibold border-b
        ${round?.won===true?'bg-accent-green/10 border-accent-green/20':round?.won===false?'bg-accent-red/10 border-accent-red/20':'bg-casino-input border-casino-border'}`}>
        <span className="text-text-secondary">
          {!round ? 'Place your bet' : round.finished ? (round.won ? 'Cashed out!' : 'Boom! Hit a mine.') : `${round.revealed.size} / ${round.totalTiles - round.mineCount} safe`}
        </span>
        {round && (
          <span className={round.won===false?'text-accent-red':'text-accent-green'}>
            ×{round.multiplier.toFixed(4)} <span className="text-text-muted font-normal">(${(round.nextPayout/100).toFixed(2)})</span>
          </span>
        )}
      </div>

      {/* Grid — always visible */}
      <div className="p-6 flex justify-center">
        <div className="grid gap-2" style={{gridTemplateColumns:`repeat(${displayGrid},minmax(0,1fr))`,maxWidth:Math.min(displayGrid*56,450)}}>
          {Array.from({length:displayTiles},(_,i)=>{
            const isR=round?.revealed.has(i) ?? false;
            const isM=round?.mines?.has(i) ?? false;
            const isHit=!!isFinished && round?.won===false && isR && isM;
            const isShow=!!isFinished && isM && !isHit;
            const canClick = !!inPlay && !isR;
            let cls='bg-casino-input border-casino-border';
            if (canClick) cls += ' hover:border-accent-cyan/40 hover:bg-casino-hover cursor-pointer';
            if(isHit) cls='bg-accent-red/20 border-accent-red/50'; else if(isShow) cls='bg-accent-red/10 border-accent-red/30'; else if(isR) cls='bg-accent-green/15 border-accent-green/40';
            return <button key={i} type="button" disabled={!canClick || loading} onClick={()=>reveal(i)}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-lg border-2 flex items-center justify-center transition-all duration-150 text-lg font-bold disabled:cursor-default ${cls}`}>
              {isHit?'💥':isShow?'💣':isR?'💎':''}</button>;
          })}
        </div>
      </div>

      {/* Controls — always visible */}
      <div className="px-6 pb-6 space-y-3">
        {/* Settings — shown when not in active play, centered */}
        {!inPlay && (
          <div className="flex flex-wrap justify-center gap-3">
            <div className="w-24"><label className="label">Grid</label>
              <select className="input w-full" value={gridSide} onChange={(e) => setGridSide(Number(e.target.value))}>
                {[3,4,5,6,7,8].map((n) => <option key={n} value={n}>{n}×{n}</option>)}</select></div>
            <div className="w-20"><label className="label">Mines</label>
              <input type="number" min={1} max={totalTiles-1} value={mineCount}
                onChange={(e) => setMineCount(Math.max(1,Math.min(totalTiles-1,Number(e.target.value)||1)))} className="input w-full" /></div>
            <div className="w-28"><label className="label">Wager ($)</label>
              <div className="flex"><span className="bg-casino-border px-2 flex items-center text-text-muted text-sm rounded-l-lg">$</span>
                <input type="text" className="input rounded-l-none flex-1 min-w-0" value={wagerStr} onChange={(e) => setWagerStr(e.target.value)} /></div></div>
          </div>
        )}
        {/* Single action button — always in same position */}
        {inPlay ? (
          <button type="button" onClick={cashout} disabled={loading||round!.revealed.size===0}
            className="btn-green w-full py-3 text-base">{loading?'...':`Cash out $${(round!.nextPayout/100).toFixed(2)}`}</button>
        ) : isFinished ? (
          <button type="button" onClick={newRound} className="btn-primary w-full py-3 text-base">New Round</button>
        ) : (
          <>
            {!wagerInRange && (
              <p className="text-accent-red text-xs">
                {wagerCents < minCents ? `Minimum bet $${(minCents / 100).toFixed(2)}` : `Maximum bet $${(maxCents / 100).toFixed(2)}`}
              </p>
            )}
            <button type="button" onClick={start} disabled={loading||balance<wagerCents||!wagerInRange}
              className="btn-primary w-full py-3 text-base">{loading?'...':'Start'}</button>
          </>
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   ROULETTE GAME
   — always-visible wheel, multi-bet chip placement, result after anim
   ═════════════════════════════════════════════════════════════════════ */
const RED_NUMS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const WHEEL_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];

type RouletteBetType = 'straight'|'red'|'black'|'odd'|'even'|'low'|'high'|'dozen1'|'dozen2'|'dozen3'|'col1'|'col2'|'col3';
type PlacedBet = { betType: RouletteBetType; number?: number; amount: number };

const wheelGradient = (() => {
  const segs = WHEEL_ORDER.map((n, i) => {
    const c = n === 0 ? '#16a34a' : RED_NUMS.has(n) ? '#dc2626' : '#1a1a2e';
    return `${c} ${(i/37*360).toFixed(2)}deg ${((i+1)/37*360).toFixed(2)}deg`;
  });
  return `conic-gradient(from 0deg, ${segs.join(', ')})`;
})();

/* Smaller wheel component — always visible */
function RouletteWheel({ spinning, resultNum, showResult, onDone }: {
  spinning: boolean; resultNum: number | null; showResult: boolean; onDone: () => void;
}) {
  const [rotation, setRotation] = useState(0);
  const doneRef = useRef(false);

  useEffect(() => {
    if (spinning && resultNum != null && !doneRef.current) {
      doneRef.current = true;
      const idx = WHEEL_ORDER.indexOf(resultNum);
      const segAngle = 360 / 37;
      const targetAngle = idx * segAngle + segAngle / 2;
      // The segment at targetAngle must end up at 0° (the pointer at the top)
      // So total rotation mod 360 must equal (360 - targetAngle)
      const desiredMod = ((360 - targetAngle) % 360 + 360) % 360;
      setRotation(prev => {
        const currentMod = ((prev % 360) + 360) % 360;
        let delta = desiredMod - currentMod;
        if (delta <= 0) delta += 360; // always rotate forward
        return prev + 360 * 14 + delta;
      });
      setTimeout(() => { doneRef.current = false; onDone(); }, 8500);
    }
  }, [spinning, resultNum]); // eslint-disable-line

  const borderW = 10; // px — thick gold border
  return (
    <div className="relative w-56 h-56 sm:w-64 sm:h-64 mx-auto flex-shrink-0">
      {/* Pointer */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 -mt-1 z-20">
        <div className="w-0 h-0 border-l-[7px] border-r-[7px] border-t-[13px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow-lg" />
      </div>
      {/* Thick gold border */}
      <div className="absolute inset-0 rounded-full shadow-[0_0_28px_rgba(217,119,6,0.4)] z-10 pointer-events-none"
        style={{ border: `${borderW}px solid`, borderColor: '#b45309', backgroundClip: 'padding-box' }}>
        {/* inner gold ring highlight */}
        <div className="absolute inset-[-1px] rounded-full border-2 border-amber-400/30 pointer-events-none" />
      </div>
      {/* Spinning wheel */}
      <div className="absolute rounded-full overflow-hidden wheel-transition"
        style={{ inset: `${borderW}px`, transform: `rotate(${rotation}deg)`, background: wheelGradient }}>
        {/* Segment lines */}
        {WHEEL_ORDER.map((_, i) => (
          <div key={i} className="absolute w-px h-1/2 bg-amber-900/30 left-1/2 top-0 origin-bottom"
            style={{ transform: `rotate(${i / 37 * 360}deg)` }} />
        ))}
        {/* Numbers — positioned with trig, pushed outward for wider slices */}
        {WHEEL_ORDER.map((n, i) => {
          const angleDeg = (i + 0.5) / 37 * 360;
          const angleRad = (angleDeg - 90) * Math.PI / 180;
          const radius = 40; // % — pushed outward for wider number area
          const x = 50 + radius * Math.cos(angleRad);
          const y = 50 + radius * Math.sin(angleRad);
          return (
            <div key={n} className="absolute text-[9px] sm:text-[10px] font-extrabold text-white"
              style={{
                left: `${x}%`, top: `${y}%`,
                transform: `translate(-50%, -50%) rotate(${angleDeg}deg)`,
                textShadow: '0 1px 4px rgba(0,0,0,0.95)',
              }}>
              {n}
            </div>
          );
        })}
      </div>
      {/* Center hub */}
      <div className="absolute inset-0 m-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-emerald-900 to-emerald-950 border-2 border-amber-600/60 z-10 flex items-center justify-center shadow-lg">
        {showResult && resultNum != null ? (
          <span className={`text-lg sm:text-xl font-extrabold ${resultNum === 0 ? 'text-green-400' : RED_NUMS.has(resultNum) ? 'text-red-400' : 'text-white'}`}>
            {resultNum}
          </span>
        ) : spinning ? (
          <div className="w-3 h-3 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
        ) : null}
      </div>
    </div>
  );
}

/* Chip stack rendered on a bet area */
function ChipStack({ amount }: { amount: number }) {
  const label = amount >= 100 ? `$${amount}` : amount >= 1 ? `$${amount}` : `${Math.round(amount * 100)}¢`;
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
      <div className="w-7 h-7 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 border-2 border-amber-300 shadow-lg flex items-center justify-center text-[7px] font-extrabold text-amber-900 chip-active">
        {label}
      </div>
    </div>
  );
}

/* Bet key for map lookup */
function betKey(type: RouletteBetType, num?: number) {
  return type === 'straight' ? `s${num}` : type;
}

function RouletteGame({ balance, onUpdate, limit }: { balance: number; onUpdate: () => void; limit?: GameLimit }) {
  const [chipValue, setChipValue] = useState(1);
  const [placedBets, setPlacedBets] = useState<Map<string, PlacedBet>>(new Map());
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [resultData, setResultData] = useState<{ number: number; color: string; bets: RouletteBetResult[]; totalPayout: number } | null>(null);
  const [history, setHistory] = useState<{ number: number; color: string }[]>([]);
  const pendingHistoryRef = useRef<{ number: number; color: string } | null>(null);
  const lockRef = useRef(false);

  const totalWager = Array.from(placedBets.values()).reduce((s, b) => s + Math.round(b.amount * 100), 0);
  const minCents = limit?.minBet ?? 50;
  const maxCents = limit?.maxBet ?? 10000;
  const totalWagerInRange = totalWager >= minCents && totalWager <= maxCents;

  const placeBet = (type: RouletteBetType, num?: number) => {
    if (spinning) return;
    const key = betKey(type, num);
    setPlacedBets(prev => {
      const next = new Map(prev);
      const existing = next.get(key);
      if (existing) {
        next.set(key, { ...existing, amount: existing.amount + chipValue });
      } else {
        next.set(key, { betType: type, number: num, amount: chipValue });
      }
      return next;
    });
  };

  const clearBets = () => { if (!spinning) setPlacedBets(new Map()); };

  const undoLastBet = () => {
    if (spinning) return;
    setPlacedBets(prev => {
      const next = new Map(prev);
      const keys = Array.from(next.keys());
      if (keys.length > 0) next.delete(keys[keys.length - 1]);
      return next;
    });
  };

  const spin = async () => {
    if (lockRef.current || spinning || placedBets.size === 0) return;
    lockRef.current = true;
    setLoading(true);
    setShowResult(false);

    const betsArray = Array.from(placedBets.values()).map(b => ({
      betType: b.betType,
      number: b.number,
      amount: Math.round(b.amount * 100),
    }));
    const wagerCents = betsArray.reduce((s, b) => s + b.amount, 0);

    try {
      const res = await api.bet('roulette', wagerCents, { bets: betsArray });
      if (res.result) {
        const r = {
          number: (res.result as any).result,
          color: (res.result as any).color,
          bets: (res.result as any).bets as RouletteBetResult[],
          totalPayout: (res.result as any).totalPayout,
        };
        setResultData(r);
        setSpinning(true); // wheel starts spinning — result hidden until anim done
        // DON'T update history yet — wait for wheel animation to finish
        pendingHistoryRef.current = { number: r.number, color: r.color };
      }
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  };

  const onWheelDone = () => {
    setSpinning(false);
    setShowResult(true);
    // Capture ref value BEFORE nulling — otherwise the state updater reads null
    const entry = pendingHistoryRef.current;
    pendingHistoryRef.current = null;
    if (entry) {
      setHistory(h => [entry, ...h].slice(0, 20));
    }
    lockRef.current = false;
  };

  const numColor = (n: number) => n === 0 ? 'bg-green-600' : RED_NUMS.has(n) ? 'bg-red-600' : 'bg-gray-800';
  const hasBet = (type: RouletteBetType, num?: number) => placedBets.has(betKey(type, num));
  const getBetAmount = (type: RouletteBetType, num?: number) => placedBets.get(betKey(type, num))?.amount;

  const boardRows = [
    [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36],
    [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35],
    [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34],
  ];

  return (
    <div className="card overflow-hidden">
      <LimitDisplay limit={limit} />
      {/* Wheel — top center, always visible */}
      <div className="relative bg-gradient-to-b from-emerald-950 via-emerald-900 to-casino-card py-4 px-4">
        <RouletteWheel spinning={spinning} resultNum={resultData?.number ?? null} showResult={showResult} onDone={onWheelDone} />
        {/* Win/loss result — only after animation, centered below wheel */}
        <div className="text-center mt-2 min-h-[28px]">
          {showResult && resultData && (
            <div className="animate-slide-up">
              {resultData.bets.filter(b => b.win).length > 0 ? (
                <p className="text-accent-green font-bold text-sm">WIN +${(resultData.totalPayout / 100).toFixed(2)}</p>
              ) : (
                <p className="text-accent-red font-bold text-sm">No luck this spin</p>
              )}
            </div>
          )}
          {spinning && <p className="text-emerald-400/40 text-xs">Spinning...</p>}
        </div>
        {/* History — centered below result */}
        {history.length > 0 && (
          <div className="flex gap-1 mt-2 flex-wrap justify-center">
            {history.slice(0, 14).map((h, i) => (
              <div key={i} className={`w-5 h-5 rounded-full flex items-center justify-center text-[7px] text-white font-bold ${numColor(h.number)} ${i===0?'ring-1 ring-amber-400':''}`}>
                {h.number}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-3 sm:p-4 space-y-3">
        {/* Roulette Board — proper layout with 0 spanning rows */}
        <div className="overflow-x-auto">
          <div className="min-w-[560px]">
            <div className="grid gap-[2px]" style={{ gridTemplateColumns: '36px repeat(12, 1fr) 36px', gridTemplateRows: 'repeat(3, 36px)' }}>
              {/* Zero — spans all 3 rows */}
              <button type="button" onClick={() => placeBet('straight', 0)}
                style={{ gridRow: '1 / 4' }}
                className={`relative rounded-l text-white text-sm font-bold bg-green-600 hover:bg-green-500 transition flex items-center justify-center
                  ${hasBet('straight', 0) ? 'ring-2 ring-accent-cyan ring-inset' : ''}`}>
                0
                {hasBet('straight', 0) && <ChipStack amount={getBetAmount('straight', 0)!} />}
              </button>

              {/* Number rows */}
              {boardRows.map((row, ri) =>
                row.map(n => (
                  <button key={n} type="button" onClick={() => placeBet('straight', n)}
                    className={`relative text-white text-[11px] font-bold transition hover:opacity-80 flex items-center justify-center
                      ${RED_NUMS.has(n) ? 'bg-red-600' : 'bg-gray-800'}
                      ${hasBet('straight', n) ? 'ring-2 ring-accent-cyan ring-inset' : ''}`}>
                    {n}
                    {hasBet('straight', n) && <ChipStack amount={getBetAmount('straight', n)!} />}
                  </button>
                )).concat(
                  <button key={`col${ri}`} type="button" onClick={() => placeBet((`col${3 - ri}`) as RouletteBetType)}
                    className={`relative text-[10px] font-bold transition border border-casino-border/50 flex items-center justify-center
                      ${hasBet(`col${3 - ri}` as RouletteBetType) ? 'border-accent-cyan text-accent-cyan bg-accent-cyan/10' : 'text-text-muted hover:text-text-primary'}`}>
                    2:1
                    {hasBet(`col${3 - ri}` as RouletteBetType) && <ChipStack amount={getBetAmount(`col${3 - ri}` as RouletteBetType)!} />}
                  </button>
                )
              )}
            </div>

            {/* Dozens */}
            <div className="grid grid-cols-3 gap-[2px] mt-[2px]">
              {(['dozen1','dozen2','dozen3'] as const).map((d, i) => (
                <button key={d} type="button" onClick={() => placeBet(d)}
                  className={`relative h-8 text-[10px] font-bold transition border border-casino-border/50 flex items-center justify-center
                    ${hasBet(d) ? 'border-accent-cyan text-accent-cyan bg-accent-cyan/10' : 'text-text-muted hover:text-text-primary'}`}>
                  {['1st 12','2nd 12','3rd 12'][i]}
                  {hasBet(d) && <ChipStack amount={getBetAmount(d)!} />}
                </button>
              ))}
            </div>

            {/* Outside bets */}
            <div className="grid grid-cols-6 gap-[2px] mt-[2px]">
              {([
                { type: 'low' as const, label: '1-18' },
                { type: 'even' as const, label: 'Even' },
                { type: 'red' as const, label: '◆ Red' },
                { type: 'black' as const, label: '◆ Black' },
                { type: 'odd' as const, label: 'Odd' },
                { type: 'high' as const, label: '19-36' },
              ]).map(({ type, label }) => (
                <button key={type} type="button" onClick={() => placeBet(type)}
                  className={`relative h-8 text-[10px] font-bold transition border border-casino-border/50 flex items-center justify-center
                    ${type === 'red' ? 'text-red-400' : type === 'black' ? 'text-gray-300' : ''}
                    ${hasBet(type) ? 'border-accent-cyan text-accent-cyan bg-accent-cyan/10' : 'text-text-muted hover:text-text-primary'}`}>
                  {label}
                  {hasBet(type) && <ChipStack amount={getBetAmount(type)!} />}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chip denominations — centered */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex gap-1.5 justify-center">
            {[0.1, 0.5, 1, 5, 25, 100].map(v => (
              <button key={v} type="button" onClick={() => setChipValue(v)}
                className={`w-9 h-9 rounded-full text-[9px] font-bold transition shadow flex items-center justify-center border-2
                  ${chipValue === v
                    ? 'bg-gradient-to-br from-amber-400 to-amber-600 border-amber-300 text-amber-900 scale-110'
                    : 'bg-casino-card border-casino-border text-text-secondary hover:border-amber-500/50'}`}>
                {v < 1 ? `${v*100}¢` : `$${v}`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {placedBets.size > 0 && (
              <>
                <button type="button" onClick={undoLastBet} disabled={spinning}
                  className="text-text-muted hover:text-text-primary text-xs px-2 py-1 rounded border border-casino-border hover:border-casino-hover transition">Undo</button>
                <button type="button" onClick={clearBets} disabled={spinning}
                  className="text-accent-red hover:text-red-300 text-xs px-2 py-1 rounded border border-accent-red/30 hover:border-accent-red/60 transition">Clear</button>
              </>
            )}
            <span className="text-text-muted text-xs">{placedBets.size} bet{placedBets.size !== 1 ? 's' : ''}</span>
            <span className="text-accent-cyan font-bold text-sm">${(totalWager / 100).toFixed(2)}</span>
          </div>
        </div>
        {placedBets.size > 0 && !totalWagerInRange && (
          <p className="text-accent-red text-xs">
            {totalWager < minCents ? `Minimum total bet $${(minCents / 100).toFixed(2)}` : `Maximum total bet $${(maxCents / 100).toFixed(2)}`}
          </p>
        )}
        <button type="button" onClick={spin}
          disabled={loading || spinning || placedBets.size === 0 || balance < totalWager || !totalWagerInRange}
          className="btn-primary w-full py-2.5">
          {spinning ? 'Spinning...' : loading ? '...' : `Spin — $${(totalWager / 100).toFixed(2)}`}
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   BLACKJACK GAME
   — all controls always visible, chips add to wager, clear btn
   ═════════════════════════════════════════════════════════════════════ */

function CardFront({ card }: { card: BlackjackCard }) {
  const isRed = card.suit === '♥' || card.suit === '♦';
  return (
    <div className="w-14 h-[84px] sm:w-16 sm:h-24 rounded-lg bg-white border border-gray-200 flex flex-col items-center justify-center shadow-lg">
      <span className={`text-sm sm:text-base font-extrabold leading-none ${isRed ? 'text-red-600' : 'text-gray-900'}`}>
        {card.rank}
      </span>
      <span className={`text-base sm:text-lg leading-none ${isRed ? 'text-red-600' : 'text-gray-900'}`}>
        {card.suit}
      </span>
    </div>
  );
}

function CardBack() {
  return (
    <div className="w-14 h-[84px] sm:w-16 sm:h-24 rounded-lg bg-gradient-to-br from-blue-700 via-blue-800 to-blue-900 border border-blue-500/50 shadow-lg flex items-center justify-center">
      <div className="w-8 h-14 rounded border border-blue-400/20 bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,rgba(255,255,255,0.03)_3px,rgba(255,255,255,0.03)_6px)]" />
    </div>
  );
}

function AnimatedCard({ card, hidden, delay, flipping }: {
  card: BlackjackCard; hidden?: boolean; delay: number; flipping?: boolean;
}) {
  // Face-up card — no 3D needed (player cards, dealer card 0, drawn cards)
  if (!hidden && !flipping) {
    return (
      <div className="animate-deal" style={{ animationDelay: `${delay}s` }}>
        <CardFront card={card} />
      </div>
    );
  }

  // Two-sided 3D card — used for the hole card (face-down → flip → face-up)
  // When flipping=true the container rotates 180deg, hiding the back and revealing the front
  return (
    <div className="animate-deal" style={{ animationDelay: `${delay}s` }}>
      <div style={{ perspective: '800px' }}>
        <div className="relative w-14 h-[84px] sm:w-16 sm:h-24"
          style={{
            transformStyle: 'preserve-3d',
            transition: 'transform 0.7s ease-in-out',
            transform: flipping ? 'rotateY(180deg)' : 'rotateY(0deg)',
          }}>
          {/* Back face — visible when not flipped */}
          <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden' }}>
            <CardBack />
          </div>
          {/* Front face — visible after flip (starts at 180deg, ends at 360deg = 0deg) */}
          <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}>
            <CardFront card={card} />
          </div>
        </div>
      </div>
    </div>
  );
}

type BJRound = {
  playerCards: BlackjackCard[];
  dealerCards: BlackjackCard[];
  playerTotal: number;
  dealerShowing?: number;
  dealerTotal?: number;
  finished: boolean;
  outcome?: string;
  multiplier?: number;
  payout?: number;
  wager: number;
  // Split
  isSplit?: boolean;
  hand2Cards?: BlackjackCard[];
  hand2Total?: number;
  hand2Outcome?: string;
  hand2Payout?: number;
  activeHand?: number;
  // Insurance
  insuranceAvailable?: boolean;
  canSplit?: boolean;
  // Dealer had blackjack before player could act — show "See result" to reveal
  immediateDealerBlackjack?: boolean;
};

function BlackjackGame({ balance, onUpdate, limit }: { balance: number; onUpdate: () => void; limit?: GameLimit }) {
  const [wagerCents, setWagerCents] = useState(500);
  const [loading, setLoading] = useState(false);
  const [round, setRound] = useState<BJRound | null>(null);
  const [dealerRevealed, setDealerRevealed] = useState(false);
  const [dealingPhase, setDealingPhase] = useState(false);
  const [showOutcome, setShowOutcome] = useState(false);
  const [dealerDrawCount, setDealerDrawCount] = useState(0); // cards beyond initial 2 to show
  const prevCardCountRef = useRef({ player: 0, dealer: 0 });
  const minCents = limit?.minBet ?? 50;
  const maxCents = limit?.maxBet ?? 10000;
  const wagerInRange = wagerCents >= minCents && wagerCents <= maxCents;

  const addChip = (val: number) => {
    if (round && !round.finished) return;
    setWagerCents(w => w + Math.round(val * 100));
  };
  const clearWager = () => {
    if (round && !round.finished) return;
    setWagerCents(0);
  };

  /**
   * Staged dealer reveal:
   * 1. Flip the hole card face-up
   * 2. After flip completes, draw additional cards one by one
   * 3. Show outcome after all cards are visible
   */
  const revealTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const scheduleReveal = (totalDealerCards: number, _prevDealerCards: number, immediate?: boolean) => {
    // Clear any pending timers from a previous reveal
    revealTimers.current.forEach(t => clearTimeout(t));
    revealTimers.current = [];

    if (immediate) {
      setDealerDrawCount(99);
      revealTimers.current.push(setTimeout(() => { setDealerRevealed(true); setShowOutcome(true); setDealingPhase(false); }, 300));
      return;
    }
    const drawnCards = Math.max(0, totalDealerCards - 2); // extra cards dealer drew beyond initial 2

    // Step 1: flip the hole card
    const flipStart = 500;
    revealTimers.current.push(setTimeout(() => setDealerRevealed(true), flipStart));

    // Step 2: after flip animation completes (~700ms), deal extra cards one by one
    const flipDone = flipStart + 800;
    for (let i = 1; i <= drawnCards; i++) {
      revealTimers.current.push(setTimeout(() => setDealerDrawCount(i), flipDone + (i - 1) * 700));
    }

    // Step 3: show outcome after all cards visible + buffer for last card's deal animation
    const allDone = drawnCards > 0
      ? flipDone + (drawnCards - 1) * 700 + 900
      : flipStart + 1000;
    revealTimers.current.push(setTimeout(() => { setShowOutcome(true); setDealingPhase(false); }, allDone));
  };

  const deal = async () => {
    if (wagerCents <= 0 || loading || (round && !round.finished)) return;
    setLoading(true);
    setDealerRevealed(false);
    setDealingPhase(true);
    setShowOutcome(false);
    setDealerDrawCount(0);
    prevCardCountRef.current = { player: 0, dealer: 0 };
    setRound(null);
    try {
      const res = await api.bet('blackjack', wagerCents, {});
      const newRound: BJRound = {
        playerCards: res.playerCards ?? [],
        dealerCards: res.dealerCards ?? [],
        playerTotal: res.playerTotal ?? 0,
        dealerShowing: res.dealerShowing,
        dealerTotal: res.dealerTotal,
        finished: !!res.finished,
        outcome: res.outcome,
        multiplier: res.multiplier,
        payout: res.payout,
        wager: wagerCents,
        canSplit: res.canSplit,
        insuranceAvailable: res.insuranceAvailable,
        immediateDealerBlackjack: res.immediateDealerBlackjack,
      };
      setRound(newRound);
      if (newRound.finished) {
        // Player blackjack — cards dealt with staggered delays, then flip
        setTimeout(() => setDealerRevealed(true), 1800);
        setTimeout(() => { setShowOutcome(true); setDealingPhase(false); }, 2500);
      } else if (newRound.immediateDealerBlackjack) {
        // Dealer has blackjack; player must click "See result" to reveal
        setTimeout(() => setDealingPhase(false), 1800);
      } else {
        setTimeout(() => setDealingPhase(false), 1800);
      }
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  };

  const doAction = useCallback(async (action: 'hit' | 'stand' | 'double' | 'split' | 'insurance' | 'no_insurance' | 'reveal_dealer_bj') => {
    if (!round || round.finished || loading || dealingPhase) return;
    if (action === 'reveal_dealer_bj' && !round.immediateDealerBlackjack) return;
    setLoading(true);
    try {
      const res = await api.gameMove('blackjack', undefined, undefined, action);
      setRound(r => {
        if (!r) return r;
        prevCardCountRef.current = { player: r.playerCards.length, dealer: r.dealerCards?.length ?? 0 };
        return {
          ...r,
          playerCards: res.playerCards ?? r.playerCards,
          dealerCards: res.dealerCards ?? r.dealerCards,
          playerTotal: res.playerTotal ?? r.playerTotal,
          dealerShowing: res.dealerShowing ?? r.dealerShowing,
          dealerTotal: res.dealerTotal,
          finished: !!res.finished,
          outcome: res.outcome ?? r.outcome,
          multiplier: res.multiplier,
          payout: res.payout,
          wager: res.wager ?? r.wager,
          isSplit: res.isSplit ?? r.isSplit,
          hand2Cards: res.hand2Cards ?? r.hand2Cards,
          hand2Total: res.hand2Total ?? r.hand2Total,
          hand2Outcome: res.hand2Outcome ?? r.hand2Outcome,
          hand2Payout: res.hand2Payout,
          activeHand: res.activeHand ?? r.activeHand,
          canSplit: res.canSplit ?? (res.finished ? false : r.canSplit),
          insuranceAvailable: res.insuranceAvailable ?? (res.finished ? false : (action === 'insurance' || action === 'no_insurance' ? false : r.insuranceAvailable)),
          immediateDealerBlackjack: res.finished ? false : r.immediateDealerBlackjack,
        };
      });
      if (res.finished) {
        setDealerDrawCount(0);
        if (action === 'reveal_dealer_bj') {
          // Flip hole card then show outcome
          setTimeout(() => setDealerRevealed(true), 400);
          setTimeout(() => { setShowOutcome(true); setDealingPhase(false); }, 1200);
        } else {
          const totalDC = (res.dealerCards?.length ?? round.dealerCards.length);
          const prevDC = prevCardCountRef.current.dealer;
          scheduleReveal(totalDC, prevDC);
        }
      }
      onUpdate();
    } catch { /* ignore */ }
    setLoading(false);
  }, [round, loading, dealingPhase, onUpdate]); // eslint-disable-line

  const outcomeText = (o?: string) => {
    switch (o) {
      case 'blackjack': return 'BLACKJACK!';
      case 'win': return 'YOU WIN!';
      case 'push': return 'PUSH';
      case 'lose': return 'DEALER WINS';
      case 'bust': return 'BUST!';
      default: return '';
    }
  };
  const outcomeColor = (o?: string) => {
    if (o === 'blackjack' || o === 'win') return 'text-accent-green';
    if (o === 'push') return 'text-amber-400';
    return 'text-accent-red';
  };
  const outcomeBg = (o?: string) => {
    if (o === 'blackjack' || o === 'win') return 'from-green-900/60';
    if (o === 'push') return 'from-amber-900/40';
    return 'from-red-900/40';
  };

  const inPlay = round && !round.finished;
  const isFinished = round?.finished;
  const canDeal = !inPlay && wagerCents > 0 && balance >= wagerCents && !loading && wagerInRange;
  const canAct = inPlay && !loading && !dealingPhase && !round?.insuranceAvailable && !round?.immediateDealerBlackjack;
  const canSplit = canAct && !!round?.canSplit && !round?.isSplit && balance >= round.wager;

  return (
    <div className="card overflow-hidden">
      <LimitDisplay limit={limit} />
      {/* ── Felt table — always visible ──────────────────────── */}
      <div className="relative bg-gradient-to-b from-emerald-900 via-emerald-800 to-emerald-900 border-t-4 border-amber-700/40 rounded-t-[2rem] overflow-hidden"
        style={{ minHeight: 340 }}>
        <div className="absolute inset-0 opacity-5 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,0.15),transparent_60%)]" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-500/40 to-transparent" />

        {/* Dealer */}
        <div className="relative z-10 text-center pt-5 pb-3">
          <p className="text-emerald-400/50 text-[10px] font-semibold uppercase tracking-[0.2em] mb-2">Dealer</p>
          <div className="flex justify-center gap-2 min-h-[84px] items-end">
            {round ? round.dealerCards.slice(0, 2 + dealerDrawCount).map((c, i) => {
              const isNew = i >= prevCardCountRef.current.dealer;
              const isHole = i === 1 && !dealerRevealed && !showOutcome;
              const isFlipping = i === 1 && dealerRevealed && round.finished;
              return (
                <AnimatedCard key={`d-${i}-${c.rank}${c.suit}`} card={c} hidden={isHole} flipping={isFlipping}
                  delay={isNew ? (i === 0 ? 0.3 : i === 1 ? 0.9 : 0) : 0} />
              );
            }) : (
              <div className="flex gap-2 opacity-15"><CardBack /><CardBack /></div>
            )}
          </div>
          <p className="text-white/70 text-sm font-bold mt-1.5 h-5">
            {round ? (showOutcome && round.finished ? round.dealerTotal : (round.dealerShowing ?? '')) : ''}
          </p>
        </div>

        {/* Center — outcome / chip display */}
        <div className="relative z-10 text-center py-2 min-h-[48px] flex items-center justify-center">
          {showOutcome && isFinished ? (
            <div className={`animate-slide-up bg-gradient-to-b ${outcomeBg(round?.outcome)} to-transparent rounded-xl px-6 py-2`}>
              <p className={`text-xl sm:text-2xl font-extrabold ${outcomeColor(round?.outcome)} drop-shadow-lg`}>
                {outcomeText(round?.outcome)}
              </p>
              {round?.payout != null && round.payout > 0 && (
                <p className="text-emerald-300 text-xs font-semibold mt-0.5">+${(round.payout / 100).toFixed(2)}</p>
              )}
              {round?.isSplit && round.hand2Outcome && (
                <p className="text-emerald-200/60 text-[10px] mt-1">
                  Hand 1: {outcomeText(round.outcome)} • Hand 2: {outcomeText(round.hand2Outcome)}
                </p>
              )}
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 bg-emerald-950/60 rounded-full px-4 py-1.5 border border-emerald-700/30">
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 border-2 border-amber-300 shadow flex items-center justify-center text-[9px] font-extrabold text-amber-900">$</div>
              <span className="text-emerald-200 font-bold text-sm">
                {round ? `$${(round.wager / 100).toFixed(2)}` : `$${(wagerCents / 100).toFixed(2)}`}
                {round?.isSplit ? ' ×2' : ''}
              </span>
            </div>
          )}
        </div>

        {/* Dealer blackjack — player must click to reveal */}
        {round?.immediateDealerBlackjack && !round.finished && !dealingPhase && (
          <div className="relative z-10 flex items-center justify-center gap-3 pb-3">
            <span className="text-amber-400 text-sm font-semibold">Dealer may have Blackjack</span>
            <button type="button" onClick={() => doAction('reveal_dealer_bj')} disabled={loading}
              className="px-4 py-2 text-sm font-bold rounded-lg bg-accent-cyan/20 border border-accent-cyan/50 text-accent-cyan hover:bg-accent-cyan/30 transition disabled:opacity-30">
              See result
            </button>
          </div>
        )}

        {/* Insurance prompt */}
        {round?.insuranceAvailable && !round.finished && !dealingPhase && (
          <div className="relative z-10 flex items-center justify-center gap-3 pb-3">
            <span className="text-amber-400 text-sm font-semibold">Insurance?</span>
            <button type="button" onClick={() => doAction('insurance')} disabled={loading || balance < Math.floor(round.wager / 2)}
              className="px-4 py-1.5 text-sm font-bold rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 transition disabled:opacity-30">
              Yes (${(round.wager / 200).toFixed(2)})
            </button>
            <button type="button" onClick={() => doAction('no_insurance')} disabled={loading}
              className="px-4 py-1.5 text-sm font-bold rounded-lg bg-casino-input border border-casino-border text-text-secondary hover:text-text-primary transition disabled:opacity-30">
              No
            </button>
          </div>
        )}

        {/* Player hand(s) */}
        <div className="relative z-10 text-center pt-1 pb-4">
          {round?.isSplit ? (
            <div className="flex justify-center gap-6">
              {/* Hand 1 */}
              <div className={`rounded-lg px-2 py-1 transition ${round.activeHand === 0 && !round.finished ? 'ring-2 ring-accent-cyan/60' : ''}`}>
                <p className="text-emerald-400/50 text-[9px] font-semibold mb-1">Hand 1</p>
                <div className="flex gap-1 min-h-[84px] items-end justify-center">
                  {round.playerCards.map((c, i) => (
                    <AnimatedCard key={`p1-${i}-${c.rank}${c.suit}`} card={c} delay={i >= 2 ? 0.2 : 0} />
                  ))}
                </div>
                <p className={`text-xs font-bold mt-1 ${round.playerTotal > 21 ? 'text-accent-red' : 'text-accent-cyan'}`}>{round.playerTotal}</p>
              </div>
              {/* Hand 2 */}
              <div className={`rounded-lg px-2 py-1 transition ${round.activeHand === 1 && !round.finished ? 'ring-2 ring-accent-cyan/60' : ''}`}>
                <p className="text-emerald-400/50 text-[9px] font-semibold mb-1">Hand 2</p>
                <div className="flex gap-1 min-h-[84px] items-end justify-center">
                  {(round.hand2Cards ?? []).map((c, i) => (
                    <AnimatedCard key={`p2-${i}-${c.rank}${c.suit}`} card={c} delay={i >= 2 ? 0.2 : 0} />
                  ))}
                </div>
                <p className={`text-xs font-bold mt-1 ${(round.hand2Total ?? 0) > 21 ? 'text-accent-red' : 'text-accent-cyan'}`}>{round.hand2Total ?? ''}</p>
              </div>
            </div>
          ) : (
            <div className="flex justify-center gap-2 min-h-[84px] items-end">
              {round ? round.playerCards.map((c, i) => {
                const isNew = i >= prevCardCountRef.current.player;
                return (
                  <AnimatedCard key={`p-${i}-${c.rank}${c.suit}`} card={c}
                    delay={isNew ? (i === 0 ? 0 : i === 1 ? 0.6 : 0.2) : 0} />
                );
              }) : (
                <div className="flex gap-2 opacity-15"><CardBack /><CardBack /></div>
              )}
            </div>
          )}
          {!round?.isSplit && <p className="text-accent-cyan text-sm font-bold mt-1.5 h-5">{round?.playerTotal ?? ''}</p>}
          <p className="text-emerald-400/50 text-[10px] font-semibold uppercase tracking-[0.2em] mt-0.5">Player</p>
        </div>
      </div>

      {/* ── Controls bar — ALWAYS visible ────────────────────── */}
      <div className="p-3 border-t border-casino-border space-y-2.5">
        {/* Row 1: chips — centered */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex gap-1.5 justify-center">
            {[0.5, 1, 5, 10, 25, 100].map(v => (
              <button key={v} type="button"
                onClick={() => addChip(v)}
                disabled={!!inPlay}
                className={`w-9 h-9 rounded-full text-[8px] font-bold transition shadow flex items-center justify-center border-2 disabled:opacity-40
                  bg-casino-card border-casino-border text-text-secondary hover:border-amber-500/50 active:scale-95`}>
                {v < 1 ? `${v*100}¢` : `$${v}`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-accent-cyan font-bold text-sm">${(wagerCents / 100).toFixed(2)}</span>
            <button type="button" onClick={clearWager} disabled={!!inPlay}
              className="text-accent-red text-[10px] px-1.5 py-0.5 rounded border border-accent-red/30 hover:border-accent-red/60 transition disabled:opacity-30">
              Clear
            </button>
          </div>
        </div>
        {!inPlay && wagerCents > 0 && !wagerInRange && (
          <p className="text-accent-red text-xs text-center">
            {wagerCents < minCents ? `Minimum bet $${(minCents / 100).toFixed(2)}` : `Maximum bet $${(maxCents / 100).toFixed(2)}`}
          </p>
        )}
        {/* Row 2: actions */}
        <div className="flex gap-2">
          <button type="button" onClick={deal} disabled={!canDeal}
            className="btn-primary flex-1 py-2.5 text-sm font-bold disabled:opacity-30">
            {loading && !round ? '...' : 'Deal'}
          </button>
          <button type="button" onClick={() => doAction('hit')} disabled={!canAct}
            className="flex-1 py-2.5 text-sm font-bold rounded-lg bg-accent-cyan text-casino-bg hover:bg-accent-cyan/90 transition disabled:opacity-20 disabled:bg-casino-input disabled:text-text-muted">
            Hit
          </button>
          <button type="button" onClick={() => doAction('stand')} disabled={!canAct}
            className="flex-1 py-2.5 text-sm font-bold rounded-lg bg-casino-input border border-casino-border text-text-primary hover:bg-casino-hover transition disabled:opacity-20">
            Stand
          </button>
          <button type="button" onClick={() => doAction('double')}
            disabled={!canAct || !round || round.playerCards.length !== 2 || balance < round.wager}
            className="flex-1 py-2.5 text-sm font-bold rounded-lg border-2 border-amber-500/40 text-amber-400 hover:bg-amber-500/10 transition disabled:opacity-20 disabled:border-casino-border disabled:text-text-muted">
            Double
          </button>
          <button type="button" onClick={() => doAction('split')} disabled={!canSplit}
            className="flex-1 py-2.5 text-sm font-bold rounded-lg border-2 border-purple-500/40 text-purple-400 hover:bg-purple-500/10 transition disabled:opacity-20 disabled:border-casino-border disabled:text-text-muted">
            Split
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Helpers ──────────────────────────────────────────────────────── */
function NeedLogin() {
  return (
    <div className="text-center py-20">
      <p className="text-text-secondary text-lg mb-4">Please sign in to play.</p>
      <a href="/login" className="btn-primary inline-block">Sign in</a>
    </div>
  );
}

function Loading() {
  return (
    <div className="text-center py-20">
      <div className="w-8 h-8 border-2 border-accent-cyan border-t-transparent rounded-full animate-spin mx-auto" />
      <p className="text-text-muted mt-4">Loading...</p>
    </div>
  );
}
