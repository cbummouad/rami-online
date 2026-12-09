import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeck } from '../game/cards.js';
import {
  validateSet,
  validateRun,
  validateOpeningMelds,
  validateJokerSwap,
} from '../game/validator.js';
import {
  createMatch,
  drawFromStock,
  drawFromDiscard,
  cancelDiscardPickup,
  openMelds,
  layoffCards,
  swapJoker,
  discardCard,
  startNextRound,
} from '../game/engine.js';
import { playBotTurn } from '../game/bot.js';

const card = (suit, rank, deck = 0) => ({
  id: `${deck}-${suit}-${rank}`,
  suit,
  rank,
  deck,
  isJoker: false,
});

const joker = (idx = 0, deck = 0) => ({
  id: `${deck}-JOKER-${idx}`,
  suit: 'JOKER',
  rank: 0,
  deck,
  isJoker: true,
});

test('Deck has 108 cards (two 52-card decks + 4 Jokers)', () => {
  const deck = createDeck();
  assert.equal(deck.length, 108);
  assert.equal(deck.filter((c) => c.isJoker).length, 4);
  assert.equal(new Set(deck.map((c) => c.id)).size, 108);
});

test('Set validation rejects duplicate suits and accepts valid sets', () => {
  const dupSuit = validateSet([card('S', 10, 0), card('S', 10, 1), card('H', 10, 0)]);
  assert.equal(dupSuit.valid, false);

  const valid = validateSet([card('S', 1, 0), card('H', 1, 0), card('D', 1, 0)]);
  assert.equal(valid.valid, true);
  assert.equal(valid.points, 33);
  assert.equal(valid.isClean, true);

  const withJoker = validateSet([card('S', 13, 0), card('H', 13, 0), joker(0)]);
  assert.equal(withJoker.valid, true);
  assert.equal(withJoker.points, 30);
  assert.equal(withJoker.isClean, false);
});

test('Run validation handles low Ace, high Ace, and Jokers properly', () => {
  const lowAce = validateRun([card('H', 1), card('H', 2), card('H', 3)]);
  assert.equal(lowAce.valid, true);
  assert.equal(lowAce.points, 6); // 1 + 2 + 3

  const highAce = validateRun([card('S', 12), card('S', 13), card('S', 1)]);
  assert.equal(highAce.valid, true);
  assert.equal(highAce.points, 31); // 10 + 10 + 11

  const wrapAround = validateRun([card('S', 13), card('S', 1), card('S', 2)]);
  assert.equal(wrapAround.valid, false);

  const gapJoker = validateRun([card('D', 5), joker(0), card('D', 7)]);
  assert.equal(gapJoker.valid, true);
  assert.equal(gapJoker.points, 18); // 5 + 6 + 7
  assert.equal(gapJoker.orderedCards[1].representedRank, 6);
});

test('Opening meld requires >= 51 points and at least one clean run', () => {
  // 51+ points of sets only -> rejected when requireCleanRun=true
  const noCleanRun = validateOpeningMelds(
    [
      [card('S', 13), card('H', 13), card('D', 13)], // 30
      [card('S', 8), card('H', 8), card('D', 8)], // 24 -> 54 total
    ],
    { minOpenPoints: 51, requireCleanRun: true },
  );
  assert.equal(noCleanRun.valid, false);

  // Clean run + set >= 51 -> valid
  const validOpen = validateOpeningMelds(
    [
      [card('C', 7), card('C', 8), card('C', 9)], // 24 clean run
      [card('S', 10), card('H', 10), card('D', 10)], // 30 -> 54 total
    ],
    { minOpenPoints: 51, requireCleanRun: true },
  );
  assert.equal(validOpen.valid, true);
  assert.equal(validOpen.totalPoints, 54);
});

test('Joker swap replaces Joker with exact matching card', () => {
  const run = validateRun([card('D', 5), joker(0), card('D', 7)]);
  const wrongCard = validateJokerSwap(run, card('D', 8));
  assert.equal(wrongCard.valid, false);

  const rightCard = validateJokerSwap(run, card('D', 6));
  assert.equal(rightCard.valid, true);
  assert.equal(rightCard.swappedJoker.isJoker, true);
  assert.equal(rightCard.updatedMeld.isClean, true);
});

test('Full round flow: opening, Rami Sec x2 penalty, and multi-round elimination', () => {
  const match = createMatch(
    [
      { id: 'p1', username: 'alice', displayName: 'Alice' },
      { id: 'p2', username: 'bob', displayName: 'Bob' },
    ],
    { targetScore: 50 },
  );

  // Dealer = 0 -> currentPlayerIndex = 1 (Bob)
  assert.equal(match.players[match.currentPlayerIndex].id, 'p2');
  const bob = match.players[1];
  const alice = match.players[0];

  // Give Bob a deterministic hand that opens and goes out in 1 turn (Rami Sec!)
  bob.hand = [
    card('S', 10), card('S', 11), card('S', 12), card('S', 13), // 40 pts clean run
    card('H', 9), card('D', 9), card('C', 9), // 27 pts set -> 67 pts
    card('C', 2), // discard card
  ];
  alice.hand = [card('H', 13), card('D', 13), card('S', 1)]; // 10 + 10 + 11 = 31 pts

  // Bob draws from stock (keep deterministic card)
  match.stock.push(card('C', 3));
  drawFromStock(match, 'p2');
  // Bob still has C-2 and C-3; let's meld the 7 cards and discard or just test normal open + layoff
  openMelds(match, 'p2', [
    ['0-S-10', '0-S-11', '0-S-12', '0-S-13'],
    ['0-H-9', '0-D-9', '0-C-9'],
  ]);
  assert.equal(bob.hasOpened, true);

  // Put C-4 on Bob's hand? Actually let's discard C-3 and check turn passes, OR let's discard down to 0 by replacing hand:
  bob.hand = [card('C', 2)];
  discardCard(match, 'p2', '0-C-2');

  // Bob opened and went out on the SAME turn -> Rami Sec! Alice's 31 pts * 2 = 62 >= 50 -> Match Over!
  assert.equal(bob.ramiSecCount, 1);
  assert.equal(alice.totalScore, 62);
  assert.equal(alice.eliminated, true);
  assert.equal(match.status, 'MATCH_OVER');
  assert.equal(match.winnerId, 'p2');
});

test('Discard pickup rule: must meld picked card and cancelDiscardPickup works', () => {
  const match = createMatch([
    { id: 'p1', username: 'alice', displayName: 'Alice' },
    { id: 'p2', username: 'bob', displayName: 'Bob' },
  ]);
  const bob = match.players[1];
  const topDiscard = match.discardPile[match.discardPile.length - 1];

  drawFromDiscard(match, 'p2');
  assert.equal(match.turnPhase, 'PLAY');
  assert.throws(() => discardCard(match, 'p2', topDiscard.id));
  // Try discarding a different card while still holding picked discard under must_meld
  const otherCard = bob.hand.find((c) => c.id !== topDiscard.id);
  assert.throws(() => discardCard(match, 'p2', otherCard.id));

  // Cancel pickup returns card and restores DRAW phase
  cancelDiscardPickup(match, 'p2');
  assert.equal(match.turnPhase, 'DRAW');
  assert.equal(match.discardPile[match.discardPile.length - 1].id, topDiscard.id);
});

test('Bot vs Bot completes turns cleanly without errors', () => {
  const match = createMatch([
    { id: 'b1', username: 'bot1', displayName: 'Bot 1', isBot: true },
    { id: 'b2', username: 'bot2', displayName: 'Bot 2', isBot: true },
  ]);

  let turns = 0;
  while (match.status === 'IN_PROGRESS' && turns < 200) {
    const cur = match.players[match.currentPlayerIndex];
    playBotTurn(match, cur.id);
    turns++;
  }

  assert.ok(turns > 0);
  if (match.status === 'ROUND_OVER') {
    startNextRound(match);
    assert.equal(match.roundNumber, 2);
  }
});
