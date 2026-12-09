import { randomInt } from 'node:crypto';

export const SUITS = ['S', 'H', 'D', 'C'];

/**
 * Create a full 108-card Moroccan Rami deck (two 52-card decks + 4 Jokers).
 */
export function createDeck() {
  const cards = [];
  for (let deck = 0; deck < 2; deck++) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) {
        cards.push({
          id: `${deck}-${suit}-${rank}`,
          suit,
          rank,
          deck,
          isJoker: false,
        });
      }
    }
    for (let j = 0; j < 2; j++) {
      cards.push({
        id: `${deck}-JOKER-${j}`,
        suit: 'JOKER',
        rank: 0,
        deck,
        isJoker: true,
      });
    }
  }
  return shuffle(cards);
}

/**
 * Fisher-Yates shuffle using crypto.randomInt for unbiased randomness.
 */
export function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Point value of a card when left unmelded in a player's hand at round end.
 * Ace = 11, Face cards (J/Q/K) = 10, 2-10 = face value, Joker = 25 (default).
 */
export function handPenaltyPoints(card, jokerPenalty = 25) {
  if (card.isJoker) return jokerPenalty;
  if (card.rank === 1) return 11;
  if (card.rank >= 10) return 10;
  return card.rank;
}

/**
 * Point value of a rank inside a meld.
 * effectiveRank 14 is High Ace (11 pts), effectiveRank 1 is Low Ace (1 pt).
 */
export function meldRankPoints(effectiveRank) {
  if (effectiveRank === 1) return 1;
  if (effectiveRank === 14) return 11;
  if (effectiveRank >= 10) return 10;
  return effectiveRank;
}

export function formatCardLabel(card) {
  if (card.isJoker) return 'JOKER';
  const rankNames = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const suitSymbols = { S: '♠', H: '♥', D: '♦', C: '♣' };
  return `${rankNames[card.rank] || card.rank}${suitSymbols[card.suit] || ''}`;
}
