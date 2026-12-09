import type { Card, TableMeld } from '../types';

function meldRankPoints(effectiveRank: number): number {
  if (effectiveRank === 1) return 1;
  if (effectiveRank === 14) return 11;
  if (effectiveRank >= 10) return 10;
  return effectiveRank;
}

export interface MeldPreview {
  valid: boolean;
  type?: 'set' | 'run';
  points?: number;
  isClean?: boolean;
  reason?: string;
}

export function previewSet(cards: Card[]): MeldPreview {
  if (cards.length < 3 || cards.length > 4) {
    return { valid: false, reason: 'Set requires 3 or 4 cards.' };
  }
  const jokers = cards.filter((c) => c.isJoker);
  const naturals = cards.filter((c) => !c.isJoker);
  if (jokers.length > 1 || naturals.length < 2) {
    return { valid: false, reason: 'Max 1 Joker per set.' };
  }
  const targetRank = naturals[0].rank;
  const seenSuits = new Set<string>();
  for (const c of naturals) {
    if (c.rank !== targetRank || seenSuits.has(c.suit)) {
      return { valid: false, reason: 'Same rank & distinct suits required.' };
    }
    seenSuits.add(c.suit);
  }
  const effRank = targetRank === 1 ? 14 : targetRank;
  return {
    valid: true,
    type: 'set',
    points: meldRankPoints(effRank) * cards.length,
    isClean: jokers.length === 0,
  };
}

export function previewRun(cards: Card[]): MeldPreview {
  if (cards.length < 3 || cards.length > 13) {
    return { valid: false, reason: 'Run requires 3–13 cards.' };
  }
  const jokers = cards.filter((c) => c.isJoker);
  const naturals = cards.filter((c) => !c.isJoker);
  if (jokers.length > 1 || naturals.length < 2) {
    return { valid: false, reason: 'Max 1 Joker per run.' };
  }
  const suit = naturals[0].suit;
  if (naturals.some((c) => c.suit !== suit)) {
    return { valid: false, reason: 'Same suit required.' };
  }

  const hasAce = naturals.some((c) => c.rank === 1);
  const aceModes = hasAce ? [1, 14] : [1];
  let bestPoints = -1;

  for (const aceVal of aceModes) {
    const rankSet = new Set<number>();
    let dup = false;
    for (const c of naturals) {
      const r = c.rank === 1 ? aceVal : c.rank;
      if (rankSet.has(r)) {
        dup = true;
        break;
      }
      rankSet.add(r);
    }
    if (dup) continue;
    const ranks = [...rankSet].sort((a, b) => a - b);
    const minR = ranks[0];
    const maxR = ranks[ranks.length - 1];
    if (maxR - minR + 1 > cards.length) continue;

    const minStart = Math.max(1, maxR - cards.length + 1);
    const maxStart = Math.min(14 - cards.length + 1, minR);
    for (let start = minStart; start <= maxStart; start++) {
      const end = start + cards.length - 1;
      let missing = 0;
      let pts = 0;
      for (let r = start; r <= end; r++) {
        pts += meldRankPoints(r);
        if (!rankSet.has(r)) missing++;
      }
      if (missing === jokers.length && pts > bestPoints) {
        bestPoints = pts;
      }
    }
  }

  if (bestPoints < 0) {
    return { valid: false, reason: 'Not consecutive cards.' };
  }

  return {
    valid: true,
    type: 'run',
    points: bestPoints,
    isClean: jokers.length === 0,
  };
}

export function previewMeld(cards: Card[]): MeldPreview {
  const run = previewRun(cards);
  if (run.valid) return run;
  const set = previewSet(cards);
  if (set.valid) return set;
  return { valid: false, reason: 'Select a valid Set or Run (3+ cards).' };
}

export function canLayoffOnto(meld: TableMeld, selectedCards: Card[]): boolean {
  if (selectedCards.length === 0) return false;
  return previewMeld([...meld.orderedCards, ...selectedCards]).valid;
}

export function canSwapJokerInMeld(meld: TableMeld, card: Card): boolean {
  if (card.isJoker) return false;
  const joker = meld.orderedCards.find((c) => c.isJoker);
  if (!joker) return false;
  if (meld.type === 'run') {
    return card.suit === meld.suit && card.rank === joker.representedRank;
  }
  if (meld.type === 'set') {
    const usedSuits = new Set(meld.orderedCards.filter((c) => !c.isJoker).map((c) => c.suit));
    return card.rank === meld.rank && !usedSuits.has(card.suit);
  }
  return false;
}
