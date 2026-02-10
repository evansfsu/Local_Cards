import { makeRng, getAlgoVersion, serverSeedHash } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';

/* ── European Roulette (0–36, single zero) ─────────────────────────── */

export type RouletteBetType =
  | 'straight'  // single number 0–36  → 35:1
  | 'red' | 'black'                   // → 1:1
  | 'odd' | 'even'                    // → 1:1
  | 'low' | 'high'                    // 1-18 / 19-36  → 1:1
  | 'dozen1' | 'dozen2' | 'dozen3'   // → 2:1
  | 'col1' | 'col2' | 'col3';        // → 2:1

export type RouletteParams = {
  betType: RouletteBetType;
  number?: number; // only for straight bets
};

const RED_NUMBERS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const BLACK_NUMBERS = new Set([2,4,6,8,10,11,13,15,17,20,22,24,26,28,29,31,33,35]);

function getPayoutMultiplier(betType: RouletteBetType): number {
  switch (betType) {
    case 'straight': return 35;
    case 'red': case 'black': case 'odd': case 'even': case 'low': case 'high': return 1;
    case 'dozen1': case 'dozen2': case 'dozen3': return 2;
    case 'col1': case 'col2': case 'col3': return 2;
  }
}

function isWinningBet(result: number, params: RouletteParams): boolean {
  const { betType, number: betNumber } = params;
  if (betType === 'straight') return result === betNumber;
  if (result === 0) return false; // zero loses all outside bets
  switch (betType) {
    case 'red':    return RED_NUMBERS.has(result);
    case 'black':  return BLACK_NUMBERS.has(result);
    case 'odd':    return result % 2 === 1;
    case 'even':   return result % 2 === 0;
    case 'low':    return result >= 1 && result <= 18;
    case 'high':   return result >= 19 && result <= 36;
    case 'dozen1': return result >= 1 && result <= 12;
    case 'dozen2': return result >= 13 && result <= 24;
    case 'dozen3': return result >= 25 && result <= 36;
    case 'col1':   return result % 3 === 1;
    case 'col2':   return result % 3 === 2;
    case 'col3':   return result % 3 === 0;
    default:       return false;
  }
}

export function getNumberColor(n: number): 'green' | 'red' | 'black' {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

/**
 * Spin the wheel — result depends ONLY on seeds + nonce, NOT on bets.
 * This allows multiple independent bets per spin (like a real table).
 */
export function spinRoulette(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
): { result: number; color: string } {
  const rng = makeRng(serverSeed, clientSeed, nonce, 'roulette', '', getAlgoVersion());
  const result = rng.uniformInt(37); // 0–36
  const color = getNumberColor(result);
  return { result, color };
}

/**
 * Resolve a single bet against a known spin result.
 */
export { isWinningBet, getPayoutMultiplier };

/**
 * Legacy single-bet helper (still used by audit verification).
 */
export function playRoulette(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  params: RouletteParams
): { result: number; color: string; win: boolean; multiplier: number } {
  const canonicalParams = canonicalString(params);
  const rng = makeRng(serverSeed, clientSeed, nonce, 'roulette', canonicalParams, getAlgoVersion());
  const result = rng.uniformInt(37); // 0–36
  const color = getNumberColor(result);
  const win = isWinningBet(result, params);
  const multiplier = win ? getPayoutMultiplier(params.betType) : 0;
  return { result, color, win, multiplier };
}

export function rouletteVerificationPayload(
  serverSeed: string, clientSeed: string, nonce: number,
  params: RouletteParams, wager: number, result: number, win: boolean, payout: number
) {
  return {
    gameId: 'roulette',
    canonicalParams: canonicalString(params),
    serverSeedHash: serverSeedHash(serverSeed),
    clientSeed, nonce, algoVersion: getAlgoVersion(),
    outcome: { result, color: getNumberColor(result), win, payout }, wager,
  };
}
