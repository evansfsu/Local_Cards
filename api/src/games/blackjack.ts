import { makeRng, getAlgoVersion, serverSeedHash } from '../lib/rng.js';
import { canonicalString } from '../lib/canonical.js';

/* ── Blackjack (standard rules, no split, dealer stands on 17) ───── */

export type BlackjackParams = { decks?: number }; // default 6-deck
export type Card = { rank: string; suit: string; value: number };

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function cardValue(rank: string): number {
  if (rank === 'A') return 11;
  if (['K', 'Q', 'J'].includes(rank)) return 10;
  return parseInt(rank, 10);
}

function buildDeck(deckCount: number): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < deckCount; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({ rank, suit, value: cardValue(rank) });
      }
    }
  }
  return cards;
}

export function handTotal(cards: Card[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += c.value;
    if (c.rank === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handTotal(cards) === 21;
}

/** Shuffle deck using Fisher-Yates with RNG stream */
export function shuffleDeck(
  serverSeed: string, clientSeed: string, nonce: number, params: BlackjackParams
): Card[] {
  const canonicalParams = canonicalString(params);
  const rng = makeRng(serverSeed, clientSeed, nonce, 'blackjack', canonicalParams, getAlgoVersion());
  const deck = buildDeck(params.decks ?? 6);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.uniformInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Deal initial cards: player gets [0,2], dealer gets [1,3] */
export function dealInitial(deck: Card[]): { playerCards: Card[]; dealerCards: Card[]; deckIdx: number } {
  return {
    playerCards: [deck[0], deck[2]],
    dealerCards: [deck[1], deck[3]],
    deckIdx: 4,
  };
}

/** Play out dealer's hand (must hit on <17, stand on 17+) */
export function playDealer(deck: Card[], dealerCards: Card[], deckIdx: number): { dealerCards: Card[]; deckIdx: number } {
  const hand = [...dealerCards];
  let idx = deckIdx;
  while (handTotal(hand) < 17) {
    hand.push(deck[idx++]);
  }
  return { dealerCards: hand, deckIdx: idx };
}

export type BlackjackOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

/** Resolve after dealer plays */
export function resolveHand(playerCards: Card[], dealerCards: Card[]): { outcome: BlackjackOutcome; multiplier: number } {
  const pTotal = handTotal(playerCards);
  const dTotal = handTotal(dealerCards);
  const pBJ = isBlackjack(playerCards);
  const dBJ = isBlackjack(dealerCards);

  if (pBJ && dBJ) return { outcome: 'push', multiplier: 1 };   // both blackjack = push
  if (pBJ) return { outcome: 'blackjack', multiplier: 2.5 };   // 3:2 payout
  if (dBJ) return { outcome: 'lose', multiplier: 0 };
  if (pTotal > 21) return { outcome: 'bust', multiplier: 0 };
  if (dTotal > 21) return { outcome: 'win', multiplier: 2 };
  if (pTotal > dTotal) return { outcome: 'win', multiplier: 2 };
  if (pTotal === dTotal) return { outcome: 'push', multiplier: 1 };
  return { outcome: 'lose', multiplier: 0 };
}

export function blackjackVerificationPayload(
  serverSeed: string, clientSeed: string, nonce: number,
  params: BlackjackParams, wager: number, playerCards: Card[], dealerCards: Card[],
  outcome: string, payout: number
) {
  return {
    gameId: 'blackjack',
    canonicalParams: canonicalString(params),
    serverSeedHash: serverSeedHash(serverSeed),
    clientSeed, nonce, algoVersion: getAlgoVersion(),
    outcome: { playerCards, dealerCards, outcome, payout }, wager,
  };
}
