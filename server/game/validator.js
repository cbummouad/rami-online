import { meldRankPoints } from './cards.js';

/**
 * Validate whether a group of cards forms a valid Set (3 or 4 of a kind, distinct suits, max 1 Joker).
 * Returns { valid, type: 'set', points, isClean, orderedCards, representedRanks } or { valid: false, reason }.
 */
export function validateSet(cards) {
  if (!Array.isArray(cards) || cards.length < 3 || cards.length > 4) {
    return { valid: false, reason: 'A set must contain 3 or 4 cards.' };
  }

  const jokers = cards.filter((c) => c.isJoker);
  const naturals = cards.filter((c) => !c.isJoker);

  if (jokers.length > 1) {
    return { valid: false, reason: 'At most 1 Joker is allowed per set.' };
  }
  if (naturals.length < 2) {
    return { valid: false, reason: 'A set needs at least 2 natural cards.' };
  }

  const targetRank = naturals[0].rank;
  const seenSuits = new Set();
  for (const c of naturals) {
    if (c.rank !== targetRank) {
      return { valid: false, reason: 'All cards in a set must share the same rank.' };
    }
    if (seenSuits.has(c.suit)) {
      return { valid: false, reason: 'Cards in a set must have distinct suits.' };
    }
    seenSuits.add(c.suit);
  }

  const allSuits = ['S', 'H', 'D', 'C'];
  const missingSuits = allSuits.filter((s) => !seenSuits.has(s));
  const effRank = targetRank === 1 ? 14 : targetRank;
  const pointsPerCard = meldRankPoints(effRank);
  const points = pointsPerCard * cards.length;

  const ordered = [
    ...naturals.sort((a, b) => allSuits.indexOf(a.suit) - allSuits.indexOf(b.suit)),
    ...jokers.map((j, idx) => ({
      ...j,
      representedSuit: missingSuits[idx] || null,
      representedRank: targetRank,
      effectiveRank: effRank,
    })),
  ];

  return {
    valid: true,
    type: 'set',
    rank: targetRank,
    points,
    isClean: jokers.length === 0,
    orderedCards: ordered,
  };
}

/**
 * Validate whether a group of cards forms a valid Run (3-13 consecutive cards of same suit, max 1 Joker).
 * Ace can be low (A-2-3) or high (Q-K-A), never wrapping around (K-A-2).
 */
export function validateRun(cards) {
  if (!Array.isArray(cards) || cards.length < 3 || cards.length > 13) {
    return { valid: false, reason: 'A run must contain 3 to 13 cards.' };
  }

  const jokers = cards.filter((c) => c.isJoker);
  const naturals = cards.filter((c) => !c.isJoker);

  if (jokers.length > 1) {
    return { valid: false, reason: 'At most 1 Joker is allowed per run.' };
  }
  if (naturals.length < 2) {
    return { valid: false, reason: 'A run needs at least 2 natural cards.' };
  }

  const suit = naturals[0].suit;
  for (const c of naturals) {
    if (c.suit !== suit) {
      return { valid: false, reason: 'All cards in a run must have the same suit.' };
    }
  }

  const hasAce = naturals.some((c) => c.rank === 1);
  const aceModes = hasAce ? [1, 14] : [1];
  let best = null;

  for (const aceVal of aceModes) {
    const rankMap = new Map();
    let duplicate = false;
    for (const c of naturals) {
      const r = c.rank === 1 ? aceVal : c.rank;
      if (rankMap.has(r)) {
        duplicate = true;
        break;
      }
      rankMap.set(r, c);
    }
    if (duplicate) continue;

    const natRanks = [...rankMap.keys()].sort((a, b) => a - b);
    const minR = natRanks[0];
    const maxR = natRanks[natRanks.length - 1];
    const span = maxR - minR + 1;
    if (span > cards.length) continue;

    const minStart = Math.max(1, maxR - cards.length + 1);
    const maxStart = Math.min(14 - cards.length + 1, minR);

    for (let start = minStart; start <= maxStart; start++) {
      const end = start + cards.length - 1;
      // Check that all natural ranks fall within [start, end] (guaranteed by minStart/maxStart)
      // Count gaps and ensure jokers cover them
      const missingRanks = [];
      for (let r = start; r <= end; r++) {
        if (!rankMap.has(r)) missingRanks.push(r);
      }
      if (missingRanks.length !== jokers.length) continue;

      let points = 0;
      const ordered = [];
      let jokerIdx = 0;
      for (let r = start; r <= end; r++) {
        points += meldRankPoints(r);
        if (rankMap.has(r)) {
          ordered.push({ ...rankMap.get(r), effectiveRank: r });
        } else {
          const j = jokers[jokerIdx++];
          ordered.push({
            ...j,
            representedSuit: suit,
            representedRank: r === 14 ? 1 : r,
            effectiveRank: r,
          });
        }
      }

      if (!best || points > best.points) {
        best = {
          valid: true,
          type: 'run',
          suit,
          startRank: start,
          endRank: end,
          points,
          isClean: jokers.length === 0,
          orderedCards: ordered,
        };
      }
    }
  }

  if (!best) {
    return { valid: false, reason: 'Cards do not form a valid consecutive run of the same suit.' };
  }
  return best;
}

/**
 * Validate a single meld as either a Set or a Run.
 */
export function validateMeld(cards) {
  const runRes = validateRun(cards);
  if (runRes.valid) return runRes;
  const setRes = validateSet(cards);
  if (setRes.valid) return setRes;
  return {
    valid: false,
    reason: 'Selected cards must form a valid Set (3-4 same rank, different suits) or Run (3+ consecutive same suit).',
  };
}

/**
 * Validate a player's opening melds (Descente).
 * Checks that every group is valid, total points >= minOpenPoints,
 * and at least one group is a clean (no-Joker) Run if requireCleanRun is true.
 */
export function validateOpeningMelds(meldGroups, options = {}) {
  const { minOpenPoints = 51, requireCleanRun = true } = options;

  if (!Array.isArray(meldGroups) || meldGroups.length === 0) {
    return { valid: false, reason: 'You must select at least one meld to open.' };
  }

  const validated = [];
  let totalPoints = 0;
  let hasCleanRun = false;

  for (const group of meldGroups) {
    const res = validateMeld(group);
    if (!res.valid) {
      return { valid: false, reason: res.reason };
    }
    validated.push(res);
    totalPoints += res.points;
    if (res.type === 'run' && res.isClean) {
      hasCleanRun = true;
    }
  }

  if (requireCleanRun && !hasCleanRun) {
    return {
      valid: false,
      reason: 'Opening meld must include at least one clean run (3+ consecutive cards of the same suit with no Joker).',
    };
  }

  if (totalPoints < minOpenPoints) {
    return {
      valid: false,
      reason: `Opening meld requires at least ${minOpenPoints} points (currently ${totalPoints} pts).`,
    };
  }

  return {
    valid: true,
    melds: validated,
    totalPoints,
    hasCleanRun,
  };
}

/**
 * Check if a hand card can swap with a Joker inside an existing table meld.
 * Returns { valid, updatedMeld, swappedJoker } or { valid: false, reason }.
 */
export function validateJokerSwap(existingMeld, handCard) {
  if (!existingMeld || !Array.isArray(existingMeld.orderedCards)) {
    return { valid: false, reason: 'Invalid target meld.' };
  }
  if (!handCard || handCard.isJoker) {
    return { valid: false, reason: 'You must select a non-Joker card from your hand to swap.' };
  }

  const jokerEntry = existingMeld.orderedCards.find((c) => c.isJoker);
  if (!jokerEntry) {
    return { valid: false, reason: 'This meld does not contain a Joker.' };
  }

  if (existingMeld.type === 'run') {
    if (handCard.suit !== existingMeld.suit) {
      return { valid: false, reason: 'Card suit does not match this run.' };
    }
    const targetRank = jokerEntry.representedRank;
    if (handCard.rank !== targetRank) {
      return { valid: false, reason: 'This card does not match the exact rank the Joker represents.' };
    }
  } else if (existingMeld.type === 'set') {
    if (handCard.rank !== existingMeld.rank) {
      return { valid: false, reason: 'Card rank does not match this set.' };
    }
    const usedSuits = new Set(
      existingMeld.orderedCards.filter((c) => !c.isJoker).map((c) => c.suit),
    );
    if (usedSuits.has(handCard.suit)) {
      return { valid: false, reason: 'That suit is already present in this set.' };
    }
  }

  const newCards = existingMeld.orderedCards.map((c) => (c.id === jokerEntry.id ? handCard : c));
  const revalidated = validateMeld(newCards);
  if (!revalidated.valid) {
    return { valid: false, reason: revalidated.reason };
  }

  const swappedJoker = {
    id: jokerEntry.id,
    suit: 'JOKER',
    rank: 0,
    deck: jokerEntry.deck,
    isJoker: true,
  };

  return {
    valid: true,
    updatedMeld: revalidated,
    swappedJoker,
  };
}
