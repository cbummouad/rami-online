import { handPenaltyPoints } from './cards.js';
import { validateMeld, validateOpeningMelds } from './validator.js';
import {
  drawFromStock,
  drawFromDiscard,
  drawFirstDiscard,
  openMelds,
  layMeld,
  layoffCards,
  discardCard,
} from './engine.js';

/**
 * Find all valid non-overlapping melds from a hand using a greedy point-maximizing search.
 */
export function findBestMeldsInHand(hand) {
  const candidates = [];
  const jokers = hand.filter((c) => c.isJoker);
  const naturals = hand.filter((c) => !c.isJoker);

  // 1. Find runs per suit
  const bySuit = new Map();
  for (const c of naturals) {
    if (!bySuit.has(c.suit)) bySuit.set(c.suit, []);
    bySuit.get(c.suit).push(c);
  }

  for (const [, suitCards] of bySuit.entries()) {
    // Deduplicate ranks for run building (pick first card per rank)
    const byRank = new Map();
    for (const c of suitCards) {
      if (!byRank.has(c.rank)) byRank.set(c.rank, c);
    }
    const unique = [...byRank.values()].sort((a, b) => a.rank - b.rank);

    // Clean runs
    for (let i = 0; i < unique.length; i++) {
      for (let len = 3; i + len <= unique.length; len++) {
        const slice = unique.slice(i, i + len);
        const res = validateMeld(slice);
        if (res.valid) {
          candidates.push({ cards: slice, res });
        }
      }
    }

    // High Ace clean runs (Q-K-A, J-Q-K-A, etc.)
    if (byRank.has(1)) {
      const highUnique = unique
        .map((c) => ({ ...c, sortRank: c.rank === 1 ? 14 : c.rank }))
        .sort((a, b) => a.sortRank - b.sortRank);
      for (let i = 0; i < highUnique.length; i++) {
        for (let len = 3; i + len <= highUnique.length; len++) {
          const slice = highUnique.slice(i, i + len).map(({ sortRank, ...rest }) => rest);
          if (!slice.some((c) => c.rank === 1)) continue;
          const res = validateMeld(slice);
          if (res.valid) {
            candidates.push({ cards: slice, res });
          }
        }
      }
    }

    // Runs with 1 joker bridging a single gap
    if (jokers.length > 0 && unique.length >= 2) {
      for (let i = 0; i < unique.length - 1; i++) {
        const pair = [unique[i], unique[i + 1], jokers[0]];
        const res = validateMeld(pair);
        if (res.valid) candidates.push({ cards: pair, res });
      }
    }
  }

  // 2. Find sets per rank
  const byRank = new Map();
  for (const c of naturals) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }

  for (const [, rankCards] of byRank.entries()) {
    const distinctSuitCards = [];
    const seen = new Set();
    for (const c of rankCards) {
      if (!seen.has(c.suit)) {
        seen.add(c.suit);
        distinctSuitCards.push(c);
      }
    }
    if (distinctSuitCards.length >= 3) {
      const three = distinctSuitCards.slice(0, 3);
      const res3 = validateMeld(three);
      if (res3.valid) candidates.push({ cards: three, res: res3 });
    }
    if (distinctSuitCards.length === 4) {
      const res4 = validateMeld(distinctSuitCards);
      if (res4.valid) candidates.push({ cards: distinctSuitCards, res: res4 });
    }
    if (distinctSuitCards.length === 2 && jokers.length > 0) {
      const withJ = [...distinctSuitCards, jokers[0]];
      const resJ = validateMeld(withJ);
      if (resJ.valid) candidates.push({ cards: withJ, res: resJ });
    }
  }

  // Sort candidates: clean runs first, then highest points
  candidates.sort((a, b) => {
    const aCleanRun = a.res.type === 'run' && a.res.isClean ? 1 : 0;
    const bCleanRun = b.res.type === 'run' && b.res.isClean ? 1 : 0;
    if (aCleanRun !== bCleanRun) return bCleanRun - aCleanRun;
    return b.res.points - a.res.points;
  });

  const usedIds = new Set();
  const chosen = [];
  for (const cand of candidates) {
    if (cand.cards.some((c) => usedIds.has(c.id))) continue;
    chosen.push(cand);
    for (const c of cand.cards) usedIds.add(c.id);
  }

  return chosen;
}

/**
 * Execute one full turn for an AI bot player.
 */
export function playBotTurn(match, botId) {
  const bot = match.players.find((p) => p.id === botId);
  if (!bot || match.status !== 'IN_PROGRESS') return;

  // 1. DRAW phase
  if (match.turnPhase === 'DRAW') {
    let drewDiscard = false;
    if (match.firstDiscardAvailable && match.firstDiscardCardId) {
      const firstCard = match.discardPile.find((c) => c.id === match.firstDiscardCardId);
      if (firstCard) {
        const beforeMelds = findBestMeldsInHand(bot.hand);
        const beforePts = beforeMelds.reduce((s, m) => s + m.res.points, 0);
        const afterMelds = findBestMeldsInHand([...bot.hand, firstCard]);
        const afterPts = afterMelds.reduce((s, m) => s + m.res.points, 0);
        if (firstCard.isJoker || afterPts > beforePts || afterMelds.length > beforeMelds.length) {
          drawFirstDiscard(match, botId);
          drewDiscard = true;
        }
      }
    }
    const topDiscard = match.discardPile[match.discardPile.length - 1];
    if (!drewDiscard && topDiscard && bot.hasOpened) {
      const canLayoffImmediately = match.tableMelds.some((m) =>
        validateMeld([...m.orderedCards, topDiscard]).valid,
      );
      if (canLayoffImmediately) {
        drawFromDiscard(match, botId);
        drewDiscard = true;
      }
    }
    if (!drewDiscard) {
      drawFromStock(match, botId);
    }
  }

  if (match.status !== 'IN_PROGRESS') return;

  // 2. PLAY phase: Try opening if not opened yet
  if (!bot.hasOpened) {
    const chosen = findBestMeldsInHand(bot.hand);
    if (chosen.length > 0) {
      const groups = chosen.map((c) => c.cards);
      const check = validateOpeningMelds(groups, {
        minOpenPoints: match.settings.minOpenPoints,
        requireCleanRun: match.settings.requireCleanRun,
      });
      if (check.valid) {
        openMelds(
          match,
          botId,
          groups.map((g) => g.map((c) => c.id)),
        );
      }
    }
  }

  if (match.status !== 'IN_PROGRESS') return;

  // 3. If opened, lay additional melds and lay off cards
  if (bot.hasOpened) {
    let progress = true;
    while (progress && match.status === 'IN_PROGRESS' && bot.hand.length > 0) {
      progress = false;
      const more = findBestMeldsInHand(bot.hand);
      if (more.length > 0) {
        try {
          layMeld(
            match,
            botId,
            more[0].cards.map((c) => c.id),
          );
          progress = true;
          continue;
        } catch {
          // ignore
        }
      }

      // Try laying off 1 card at a time onto existing melds
      for (const card of [...bot.hand]) {
        if (match.status !== 'IN_PROGRESS') break;
        let laidOff = false;
        for (const meld of match.tableMelds) {
          if (validateMeld([...meld.orderedCards, card]).valid) {
            try {
              layoffCards(match, botId, meld.id, [card.id]);
              laidOff = true;
              progress = true;
              break;
            } catch {
              // ignore
            }
          }
        }
        if (laidOff) break;
      }
    }
  }

  if (match.status !== 'IN_PROGRESS' || bot.hand.length === 0) return;

  // 4. DISCARD phase: discard highest penalty card that is not the picked discard card
  const discardCandidates = bot.hand
    .filter((c) => c.id !== match.pickedDiscardCardId)
    .sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      return handPenaltyPoints(b, match.settings.jokerPenalty) - handPenaltyPoints(a, match.settings.jokerPenalty);
    });

  const toDiscard = discardCandidates[0] || bot.hand[0];
  discardCard(match, botId, toDiscard.id);
}
