import { makeRng, getAlgoVersion, serverSeedHash } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';

export type DiceParams = { target: number; over: boolean };

const HOUSE_EDGE = 0.01; // 1% house edge, matching Stake/Rainbet

/**
 * Dice game matching Stake odds:
 *  - Result: 0.00 – 99.99 (10000 outcomes)
 *  - Over X: win if result > X  →  winChance = (99.99 - X) / 100
 *  - Under X: win if result < X →  winChance = X / 100
 *  - Multiplier = (1 - houseEdge) / winChance = 0.99 / winChance
 */
export function playDice(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  params: DiceParams
): { result: number; win: boolean; multiplier: number } {
  const canonicalParams = canonicalString(params);
  const rng = makeRng(serverSeed, clientSeed, nonce, 'dice', canonicalParams, getAlgoVersion());
  const raw = rng.uniformInt(10001); // 0–10000 inclusive → 0.00–100.00
  const result = raw / 100; // two decimal places
  const win = params.over ? result > params.target : result < params.target;
  const winChance = params.over
    ? (100 - params.target) / 100
    : params.target / 100;
  const multiplier = win && winChance > 0
    ? Math.floor(((1 - HOUSE_EDGE) / winChance) * 10000) / 10000
    : 0;
  return { result: Math.round(result * 100) / 100, win, multiplier };
}

export function diceVerificationPayload(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  params: DiceParams,
  wager: number,
  result: number,
  win: boolean,
  payout: number
) {
  const canonicalParams = canonicalString(params);
  return {
    gameId: 'dice',
    canonicalParams,
    serverSeedHash: serverSeedHash(serverSeed),
    clientSeed,
    nonce,
    algoVersion: getAlgoVersion(),
    outcome: { result, win, payout },
    wager,
  };
}
