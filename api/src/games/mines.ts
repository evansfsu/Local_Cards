import { makeRng, getAlgoVersion, serverSeedHash } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';

export type MinesParams = { gridSize: number; mineCount: number };
const HOUSE_EDGE = 0.01; // 1% house edge, matching Stake/Rainbet

/** Fisher-Yates shuffle indices, then first mineCount are mines */
export function generateMinesPositions(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  params: MinesParams
): number[] {
  const canonicalParams = canonicalString(params);
  const rng = makeRng(serverSeed, clientSeed, nonce, 'mines', canonicalParams, getAlgoVersion());
  const size = Math.min(Math.max(params.gridSize * params.gridSize, 9), 100);
  const mineCount = Math.min(Math.max(params.mineCount, 1), Math.max(1, size - 1));
  const indices: number[] = Array.from({ length: size }, (_, i) => i);
  for (let i = size - 1; i > 0; i--) {
    const j = rng.uniformInt(i + 1);
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, mineCount);
}

/**
 * Correct mines multiplier matching Stake/Rainbet:
 *   fairMult = product_{i=0..k-1}  (totalTiles - i) / (safeTiles - i)
 *   mult = fairMult * (1 - houseEdge)
 *
 * Each reveal removes one tile from the pool AND one safe tile,
 * so both numerator and denominator decrease.
 */
export function getMultiplier(revealedSafe: number, mineCount: number, gridSize: number): number {
  const total = gridSize * gridSize;
  const safe = total - mineCount;
  if (revealedSafe <= 0) return 1;
  let mult = 1;
  for (let i = 0; i < revealedSafe; i++) {
    mult *= (total - i) / (safe - i);
  }
  return Math.floor(mult * (1 - HOUSE_EDGE) * 10000) / 10000; // 4 decimal places
}

export function minesVerificationPayload(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  params: MinesParams,
  minePositions: number[]
) {
  const canonicalParams = canonicalString(params);
  return {
    gameId: 'mines',
    canonicalParams,
    serverSeedHash: serverSeedHash(serverSeed),
    clientSeed,
    nonce,
    algoVersion: getAlgoVersion(),
    outcome: { minePositions },
  };
}
