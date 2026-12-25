import { createDeck, shuffle, handPenaltyPoints } from './cards.js';
import {
  validateMeld,
  validateOpeningMelds,
  validateJokerSwap,
} from './validator.js';

export const DEFAULT_SETTINGS = {
  minOpenPoints: 51,
  requireCleanRun: true,
  jokerPenalty: 25,
  targetScore: 101, // Match ends when a player reaches >= targetScore (or 0 for single-round)
  discardRule: 'must_meld', // 'must_meld' | 'free'
  handSize: 14,
};

/**
 * Create a new multi-round Rami match state for 2-4 players.
 * players: [{ id, username, displayName, avatarColor, isBot }]
 */
export function createMatch(players, customSettings = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 4) {
    throw new Error('Rami requires 2 to 4 players.');
  }

  const settings = { ...DEFAULT_SETTINGS, ...customSettings };

  const match = {
    settings,
    roundNumber: 1,
    dealerIndex: 0,
    status: 'IN_PROGRESS', // 'IN_PROGRESS' | 'ROUND_OVER' | 'MATCH_OVER'
    players: players.map((p, idx) => ({
      id: p.id,
      username: p.username,
      displayName: p.displayName || p.username,
      avatarColor: p.avatarColor || '#10b981',
      isBot: Boolean(p.isBot),
      seatIndex: idx,
      totalScore: 0,
      eliminated: false,
      ramiSecCount: 0,
      roundsWon: 0,
      hand: [],
      hasOpened: false,
      openedBeforeThisTurn: false,
    })),
    stock: [],
    discardPile: [],
    tableMelds: [],
    currentPlayerIndex: 0,
    turnPhase: 'DRAW', // 'DRAW' | 'PLAY'
    pickedDiscardCardId: null,
    pickedDiscardIsFree: false,
    pickedDiscardIndex: null,
    firstDiscardCardId: null,
    firstDiscardAvailable: false,
    firstDiscardClaimedById: null,
    firstDiscardTurnsElapsed: 0,
    firstDiscardCycleCount: 0,
    actedThisTurn: false,
    lastAction: null,
    roundHistory: [],
    winnerId: null,
  };

  dealRound(match);
  return match;
}

/**
 * Deal a fresh round for all non-eliminated players.
 */
export function dealRound(match) {
  const deck = createDeck();
  const activePlayers = match.players.filter((p) => !p.eliminated);
  if (activePlayers.length < 2) {
    finishMatch(match);
    return;
  }

  for (const p of match.players) {
    p.hand = [];
    p.hasOpened = false;
    p.openedBeforeThisTurn = false;
  }

  const handSize = match.settings.handSize || 14;
  for (let c = 0; c < handSize; c++) {
    for (const p of activePlayers) {
      p.hand.push(deck.pop());
    }
  }

  // Flip 1 card to start the discard pile (stays freely claimable during the first cycle)
  const firstDiscard = deck.pop();
  match.stock = deck;
  match.discardPile = firstDiscard ? [firstDiscard] : [];
  match.tableMelds = [];
  match.status = 'IN_PROGRESS';
  match.turnPhase = 'DRAW';
  match.pickedDiscardCardId = null;
  match.pickedDiscardIsFree = false;
  match.pickedDiscardIndex = null;
  match.firstDiscardCardId = firstDiscard ? firstDiscard.id : null;
  match.firstDiscardAvailable = Boolean(firstDiscard);
  match.firstDiscardClaimedById = null;
  match.firstDiscardTurnsElapsed = 0;
  match.firstDiscardCycleCount = activePlayers.length;
  match.actedThisTurn = false;

  // Start with the first non-eliminated player after dealer
  match.currentPlayerIndex = findNextActivePlayerIndex(match, match.dealerIndex);
  const starter = match.players[match.currentPlayerIndex];
  starter.openedBeforeThisTurn = starter.hasOpened;
  match.lastAction = {
    type: 'ROUND_START',
    roundNumber: match.roundNumber,
    playerId: starter.id,
    message: `Round ${match.roundNumber} started. ${starter.displayName}'s turn to draw.`,
  };
}

function findNextActivePlayerIndex(match, fromIndex) {
  const n = match.players.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromIndex + offset) % n;
    if (!match.players[idx].eliminated) {
      return idx;
    }
  }
  return fromIndex;
}

function assertPlayerTurn(match, playerId, expectedPhase = null) {
  if (match.status !== 'IN_PROGRESS') {
    throw new Error('Round is not currently active.');
  }
  const current = match.players[match.currentPlayerIndex];
  if (!current || current.id !== playerId) {
    throw new Error('It is not your turn.');
  }
  if (expectedPhase && match.turnPhase !== expectedPhase) {
    throw new Error(`Invalid action during ${match.turnPhase} phase.`);
  }
  return current;
}

function recycleDiscardIntoStock(match) {
  if (match.stock.length > 0) return;
  if (match.discardPile.length <= 1) return;
  const topDiscard = match.discardPile[match.discardPile.length - 1];
  const keepFirst =
    match.firstDiscardAvailable &&
    match.firstDiscardCardId &&
    topDiscard.id !== match.firstDiscardCardId
      ? match.discardPile.find((c) => c.id === match.firstDiscardCardId) || null
      : null;
  const toRecycle = match.discardPile
    .slice(0, -1)
    .filter((c) => !keepFirst || c.id !== keepFirst.id);
  if (toRecycle.length === 0) return;
  match.stock = shuffle(toRecycle);
  match.discardPile = keepFirst ? [keepFirst, topDiscard] : [topDiscard];
}

/**
 * Draw 1 card from stock.
 */
export function drawFromStock(match, playerId) {
  const player = assertPlayerTurn(match, playerId, 'DRAW');
  recycleDiscardIntoStock(match);
  if (match.stock.length === 0) {
    throw new Error('No cards left in stock or discard pile.');
  }

  const card = match.stock.pop();
  player.hand.push(card);
  match.turnPhase = 'PLAY';
  match.pickedDiscardCardId = null;
  match.pickedDiscardIsFree = false;
  match.pickedDiscardIndex = null;
  match.actedThisTurn = false;
  player.openedBeforeThisTurn = player.hasOpened;
  match.lastAction = {
    type: 'DRAW_STOCK',
    playerId: player.id,
    message: `${player.displayName} drew from the stock.`,
  };
  return { drawnCard: card };
}

/**
 * Claim the first served card freely during the opening cycle, even if buried under later discards.
 */
export function drawFirstDiscard(match, playerId) {
  const player = assertPlayerTurn(match, playerId, 'DRAW');
  if (!match.firstDiscardAvailable || !match.firstDiscardCardId) {
    throw new Error('The first served card is no longer available.');
  }
  const idx = match.discardPile.findIndex((c) => c.id === match.firstDiscardCardId);
  if (idx === -1) {
    match.firstDiscardAvailable = false;
    throw new Error('The first served card is no longer in the discard pile.');
  }

  const [card] = match.discardPile.splice(idx, 1);
  player.hand.push(card);
  match.firstDiscardAvailable = false;
  match.firstDiscardClaimedById = player.id;
  match.turnPhase = 'PLAY';
  match.pickedDiscardCardId = card.id;
  match.pickedDiscardIsFree = true;
  match.pickedDiscardIndex = idx;
  match.actedThisTurn = false;
  player.openedBeforeThisTurn = player.hasOpened;
  match.lastAction = {
    type: 'DRAW_FIRST_DISCARD',
    playerId: player.id,
    card,
    message: `${player.displayName} took the first served card!`,
  };
  return { drawnCard: card };
}

/**
 * Draw the top card from the discard pile.
 * If the first served card is still on top and available, claims it freely under Moroccan Rami rules.
 */
export function drawFromDiscard(match, playerId) {
  const player = assertPlayerTurn(match, playerId, 'DRAW');
  if (match.discardPile.length === 0) {
    throw new Error('Discard pile is empty.');
  }

  const topDiscard = match.discardPile[match.discardPile.length - 1];
  if (match.firstDiscardAvailable && topDiscard.id === match.firstDiscardCardId) {
    return drawFirstDiscard(match, playerId);
  }

  const card = match.discardPile.pop();
  player.hand.push(card);
  match.turnPhase = 'PLAY';
  match.pickedDiscardCardId = card.id;
  match.pickedDiscardIsFree = false;
  match.pickedDiscardIndex = match.discardPile.length;
  match.actedThisTurn = false;
  player.openedBeforeThisTurn = player.hasOpened;
  match.lastAction = {
    type: 'DRAW_DISCARD',
    playerId: player.id,
    card,
    message: `${player.displayName} picked up from the discard pile.`,
  };
  return { drawnCard: card };
}

/**
 * Allow returning a mistakenly picked discard card if no melds/swaps have happened yet this turn.
 */
export function cancelDiscardPickup(match, playerId) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  if (!match.pickedDiscardCardId || match.actedThisTurn) {
    throw new Error('Cannot undo discard pickup after playing melds.');
  }
  const idx = player.hand.findIndex((c) => c.id === match.pickedDiscardCardId);
  if (idx === -1) {
    throw new Error('Picked card is no longer in hand.');
  }
  const [card] = player.hand.splice(idx, 1);
  if (match.pickedDiscardIsFree) {
    const restoreIdx = Math.min(
      Math.max(0, match.pickedDiscardIndex ?? 0),
      match.discardPile.length,
    );
    match.discardPile.splice(restoreIdx, 0, card);
    match.firstDiscardAvailable = true;
    match.firstDiscardClaimedById = null;
  } else {
    match.discardPile.push(card);
  }
  match.pickedDiscardCardId = null;
  match.pickedDiscardIsFree = false;
  match.pickedDiscardIndex = null;
  match.turnPhase = 'DRAW';
  match.lastAction = {
    type: 'CANCEL_PICKUP',
    playerId: player.id,
    message: `${player.displayName} returned the discard card.`,
  };
}

function extractCardsFromHand(player, cardIds) {
  if (!Array.isArray(cardIds) || cardIds.length === 0) {
    throw new Error('No cards selected.');
  }
  const uniqueIds = new Set(cardIds);
  if (uniqueIds.size !== cardIds.length) {
    throw new Error('Duplicate card IDs provided.');
  }
  const handMap = new Map(player.hand.map((c) => [c.id, c]));
  const extracted = [];
  for (const id of cardIds) {
    const card = handMap.get(id);
    if (!card) {
      throw new Error('Selected card is not in your hand.');
    }
    extracted.push(card);
  }
  return extracted;
}

function removeCardsFromHand(player, cardIds) {
  const idSet = new Set(cardIds);
  player.hand = player.hand.filter((c) => !idSet.has(c.id));
}

let meldSeq = 1;
function createTableMeld(ownerId, validationResult) {
  return {
    id: `meld-${Date.now()}-${meldSeq++}`,
    ownerId,
    type: validationResult.type,
    suit: validationResult.suit || null,
    rank: validationResult.rank || null,
    startRank: validationResult.startRank || null,
    endRank: validationResult.endRank || null,
    points: validationResult.points,
    isClean: validationResult.isClean,
    orderedCards: validationResult.orderedCards,
  };
}

/**
 * Player opens for the first time in the round with 1+ meld groups.
 * meldCardIdGroups: string[][]
 */
export function openMelds(match, playerId, meldCardIdGroups) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  if (player.hasOpened) {
    throw new Error('You have already opened this round.');
  }

  const allIds = meldCardIdGroups.flat();
  if (new Set(allIds).size !== allIds.length) {
    throw new Error('Cannot use the same card in multiple melds.');
  }

  const groups = meldCardIdGroups.map((ids) => extractCardsFromHand(player, ids));
  const check = validateOpeningMelds(groups, {
    minOpenPoints: match.settings.minOpenPoints,
    requireCleanRun: match.settings.requireCleanRun,
  });
  if (!check.valid) {
    throw new Error(check.reason);
  }

  // If discard rule is 'must_meld' and player picked from discard, ensure the picked card is used
  // (or allow them to lay off after opening on same turn—we check at discard time too!)
  removeCardsFromHand(player, allIds);
  for (const m of check.melds) {
    match.tableMelds.push(createTableMeld(player.id, m));
  }

  player.hasOpened = true;
  match.actedThisTurn = true;
  match.lastAction = {
    type: 'OPEN_MELD',
    playerId: player.id,
    points: check.totalPoints,
    message: `${player.displayName} opened with ${check.totalPoints} points!`,
  };

  if (player.hand.length === 0) {
    concludeRound(match, player);
  }
  return { totalPoints: check.totalPoints };
}

/**
 * Lay down an additional meld after already opening.
 */
export function layMeld(match, playerId, cardIds) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  if (!player.hasOpened) {
    throw new Error('You must open first (meeting the opening point requirement) before playing individual melds.');
  }

  const cards = extractCardsFromHand(player, cardIds);
  const res = validateMeld(cards);
  if (!res.valid) {
    throw new Error(res.reason);
  }

  removeCardsFromHand(player, cardIds);
  match.tableMelds.push(createTableMeld(player.id, res));
  match.actedThisTurn = true;
  match.lastAction = {
    type: 'LAY_MELD',
    playerId: player.id,
    points: res.points,
    message: `${player.displayName} laid down a ${res.type} (${res.points} pts).`,
  };

  if (player.hand.length === 0) {
    concludeRound(match, player);
  }
  return { meld: res };
}

/**
 * Lay off 1 or more cards onto an existing table meld.
 */
export function layoffCards(match, playerId, targetMeldId, cardIds) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  if (!player.hasOpened) {
    throw new Error('You must open before laying off cards onto table melds.');
  }

  const meldIdx = match.tableMelds.findIndex((m) => m.id === targetMeldId);
  if (meldIdx === -1) {
    throw new Error('Target meld not found on the table.');
  }

  const addedCards = extractCardsFromHand(player, cardIds);
  const existing = match.tableMelds[meldIdx];
  const combined = [...existing.orderedCards, ...addedCards];

  const res = validateMeld(combined);
  if (!res.valid) {
    throw new Error(`Cannot lay off onto this meld: ${res.reason}`);
  }

  removeCardsFromHand(player, cardIds);
  match.tableMelds[meldIdx] = {
    ...existing,
    type: res.type,
    suit: res.suit || null,
    rank: res.rank || null,
    startRank: res.startRank || null,
    endRank: res.endRank || null,
    points: res.points,
    isClean: res.isClean,
    orderedCards: res.orderedCards,
  };
  match.actedThisTurn = true;
  match.lastAction = {
    type: 'LAYOFF',
    playerId: player.id,
    message: `${player.displayName} laid off ${addedCards.length} card(s).`,
  };

  if (player.hand.length === 0) {
    concludeRound(match, player);
  }
  return { updatedMeld: match.tableMelds[meldIdx] };
}

/**
 * Swap a natural card from hand for a Joker inside an existing table meld.
 */
export function swapJoker(match, playerId, targetMeldId, cardId) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  if (!player.hasOpened) {
    throw new Error('You must open before swapping a Joker from the table.');
  }

  const meldIdx = match.tableMelds.findIndex((m) => m.id === targetMeldId);
  if (meldIdx === -1) {
    throw new Error('Target meld not found.');
  }

  const [handCard] = extractCardsFromHand(player, [cardId]);
  const existing = match.tableMelds[meldIdx];
  const swapRes = validateJokerSwap(existing, handCard);
  if (!swapRes.valid) {
    throw new Error(swapRes.reason);
  }

  removeCardsFromHand(player, [cardId]);
  player.hand.push(swapRes.swappedJoker);
  match.tableMelds[meldIdx] = {
    ...existing,
    ...swapRes.updatedMeld,
    id: existing.id,
    ownerId: existing.ownerId,
  };
  match.actedThisTurn = true;
  match.lastAction = {
    type: 'SWAP_JOKER',
    playerId: player.id,
    message: `${player.displayName} swapped a card for a Joker on the table!`,
  };
  return { swappedJoker: swapRes.swappedJoker };
}

/**
 * Discard 1 card to end the turn (or win the round if hand becomes empty).
 */
export function discardCard(match, playerId, cardId) {
  const player = assertPlayerTurn(match, playerId, 'PLAY');
  const cardIdx = player.hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) {
    throw new Error('Selected card is not in your hand.');
  }

  if (match.pickedDiscardCardId) {
    if (cardId === match.pickedDiscardCardId) {
      throw new Error('You cannot discard the exact card you just picked from the discard pile.');
    }
    if (match.settings.discardRule === 'must_meld' && !match.pickedDiscardIsFree) {
      const stillInHand = player.hand.some((c) => c.id === match.pickedDiscardCardId);
      if (stillInHand) {
        throw new Error('Under "Must Meld" rules, you must play the card you picked from the discard pile before ending your turn (or undo pickup).');
      }
    }
  }

  const [discarded] = player.hand.splice(cardIdx, 1);
  match.discardPile.push(discarded);
  match.pickedDiscardCardId = null;
  match.pickedDiscardIsFree = false;
  match.pickedDiscardIndex = null;
  match.actedThisTurn = false;

  if (match.firstDiscardAvailable) {
    match.firstDiscardTurnsElapsed += 1;
    if (match.firstDiscardTurnsElapsed >= match.firstDiscardCycleCount) {
      match.firstDiscardAvailable = false;
    }
  }

  if (player.hand.length === 0) {
    concludeRound(match, player);
    return { roundEnded: true };
  }

  // Advance turn to next active player
  match.currentPlayerIndex = findNextActivePlayerIndex(match, match.currentPlayerIndex);
  match.turnPhase = 'DRAW';
  const nextPlayer = match.players[match.currentPlayerIndex];
  nextPlayer.openedBeforeThisTurn = nextPlayer.hasOpened;

  match.lastAction = {
    type: 'DISCARD',
    playerId: player.id,
    card: discarded,
    nextPlayerId: nextPlayer.id,
    message: `${player.displayName} discarded. ${nextPlayer.displayName}'s turn.`,
  };

  return { roundEnded: false, discarded };
}

function concludeRound(match, winner) {
  const isRamiSec = !winner.openedBeforeThisTurn;
  const multiplier = isRamiSec ? 2 : 1;

  winner.roundsWon += 1;
  if (isRamiSec) {
    winner.ramiSecCount += 1;
  }

  const roundBreakdown = match.players.map((p) => {
    if (p.eliminated) {
      return {
        playerId: p.id,
        displayName: p.displayName,
        roundPoints: 0,
        totalScore: p.totalScore,
        eliminated: true,
        isWinner: false,
      };
    }
    if (p.id === winner.id) {
      return {
        playerId: p.id,
        displayName: p.displayName,
        roundPoints: 0,
        totalScore: p.totalScore,
        eliminated: false,
        isWinner: true,
      };
    }

    const basePts = p.hand.reduce(
      (sum, c) => sum + handPenaltyPoints(c, match.settings.jokerPenalty),
      0,
    );
    const roundPoints = basePts * multiplier;
    p.totalScore += roundPoints;

    if (match.settings.targetScore > 0 && p.totalScore >= match.settings.targetScore) {
      p.eliminated = true;
    }

    return {
      playerId: p.id,
      displayName: p.displayName,
      roundPoints,
      basePoints: basePts,
      totalScore: p.totalScore,
      eliminated: p.eliminated,
      isWinner: false,
      remainingCards: [...p.hand],
    };
  });

  match.roundHistory.push({
    roundNumber: match.roundNumber,
    winnerId: winner.id,
    winnerName: winner.displayName,
    isRamiSec,
    multiplier,
    breakdown: roundBreakdown,
  });

  const remainingPlayers = match.players.filter((p) => !p.eliminated);
  const isSingleRound = match.settings.targetScore === 0;

  if (isSingleRound || remainingPlayers.length <= 1) {
    finishMatch(match, winner);
  } else {
    match.status = 'ROUND_OVER';
    match.lastAction = {
      type: 'ROUND_OVER',
      winnerId: winner.id,
      isRamiSec,
      message: isRamiSec
        ? `RAMI SEC! ${winner.displayName} won Round ${match.roundNumber} in one turn (×2 penalty)!`
        : `${winner.displayName} won Round ${match.roundNumber}!`,
    };
  }
}

function finishMatch(match, lastRoundWinner = null) {
  match.status = 'MATCH_OVER';
  const remaining = match.players.filter((p) => !p.eliminated);
  if (remaining.length === 1) {
    match.winnerId = remaining[0].id;
  } else {
    // Lowest total score wins (tie-breaker: last round winner)
    const sorted = [...match.players].sort((a, b) => {
      if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
      if (lastRoundWinner && a.id === lastRoundWinner.id) return -1;
      if (lastRoundWinner && b.id === lastRoundWinner.id) return 1;
      return 0;
    });
    match.winnerId = sorted[0].id;
  }
  const champion = match.players.find((p) => p.id === match.winnerId);
  match.lastAction = {
    type: 'MATCH_OVER',
    winnerId: match.winnerId,
    message: `Match complete! ${champion?.displayName || 'Winner'} wins the game!`,
  };
}

/**
 * Start the next round after ROUND_OVER.
 */
export function startNextRound(match) {
  if (match.status !== 'ROUND_OVER') {
    throw new Error('Cannot start next round unless current round is over.');
  }
  match.roundNumber += 1;
  match.dealerIndex = findNextActivePlayerIndex(match, match.dealerIndex);
  dealRound(match);
}

/**
 * Produce a sanitized view of the match state for a specific player (hiding opponents' hands and stock order).
 */
export function serializeForPlayer(match, viewerPlayerId) {
  return {
    settings: match.settings,
    roundNumber: match.roundNumber,
    status: match.status,
    turnPhase: match.turnPhase,
    currentPlayerId: match.players[match.currentPlayerIndex]?.id || null,
    pickedDiscardCardId:
      match.players[match.currentPlayerIndex]?.id === viewerPlayerId
        ? match.pickedDiscardCardId
        : null,
    pickedDiscardIsFree:
      match.players[match.currentPlayerIndex]?.id === viewerPlayerId
        ? Boolean(match.pickedDiscardIsFree)
        : false,
    actedThisTurn: match.actedThisTurn,
    stockCount: match.stock.length,
    discardTop: match.discardPile[match.discardPile.length - 1] || null,
    discardCount: match.discardPile.length,
    firstDiscardAvailable: Boolean(match.firstDiscardAvailable),
    firstDiscardCard: match.firstDiscardAvailable
      ? match.discardPile.find((c) => c.id === match.firstDiscardCardId) || null
      : null,
    tableMelds: match.tableMelds,
    lastAction: match.lastAction,
    roundHistory: match.roundHistory,
    winnerId: match.winnerId,
    players: match.players.map((p) => ({
      id: p.id,
      username: p.username,
      displayName: p.displayName,
      avatarColor: p.avatarColor,
      isBot: p.isBot,
      seatIndex: p.seatIndex,
      totalScore: p.totalScore,
      eliminated: p.eliminated,
      ramiSecCount: p.ramiSecCount,
      roundsWon: p.roundsWon,
      hasOpened: p.hasOpened,
      handCount: p.hand.length,
      hand: p.id === viewerPlayerId || match.status !== 'IN_PROGRESS' ? p.hand : undefined,
    })),
  };
}
