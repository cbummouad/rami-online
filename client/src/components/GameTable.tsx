import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  BookOpen,
  Bot,
  CheckCircle2,
  Layers,
  LogOut,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type { Card, RoomState, TableMeld } from '../types';
import { canLayoffOnto, canSwapJokerInMeld, previewMeld } from '../utils/meldPreview';
import { CardBack, PlayingCard } from './PlayingCard';

interface GameTableProps {
  room: RoomState;
  currentUserId: string;
  onDrawStock: () => Promise<void>;
  onDrawDiscard: () => Promise<void>;
  onDrawFirstDiscard: () => Promise<void>;
  onCancelPickup: () => Promise<void>;
  onOpenMelds: (groups: string[][]) => Promise<void>;
  onLayMeld: (cardIds: string[]) => Promise<void>;
  onLayoff: (targetMeldId: string, cardIds: string[]) => Promise<void>;
  onSwapJoker: (targetMeldId: string, cardId: string) => Promise<void>;
  onDiscard: (cardId: string) => Promise<void>;
  onNextRound: () => Promise<void>;
  onPlayAgain: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onSendChat: (text: string) => Promise<void>;
}

const SUIT_ORDER: Record<string, number> = { S: 0, H: 1, C: 2, D: 3, JOKER: 4 };

export const GameTable: React.FC<GameTableProps> = ({
  room,
  currentUserId,
  onDrawStock,
  onDrawDiscard,
  onDrawFirstDiscard,
  onCancelPickup,
  onOpenMelds,
  onLayMeld,
  onLayoff,
  onSwapJoker,
  onDiscard,
  onNextRound,
  onPlayAgain,
  onLeaveRoom,
  onSendChat,
}) => {
  const match = room.match!;
  const me = match.players.find((p) => p.id === currentUserId)!;
  const isHost = room.hostId === currentUserId;
  const isMyTurn = match.status === 'IN_PROGRESS' && match.currentPlayerId === currentUserId;

  // Ordered hand card IDs for custom user sorting / drag-drop
  const [handOrder, setHandOrder] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [stagedGroups, setStagedGroups] = useState<string[][]>([]);
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showChat, setShowChat] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [chatText, setChatText] = useState('');

  // Keep handOrder synchronized with server hand
  useEffect(() => {
    const serverHand = me.hand || [];
    const serverIds = new Set(serverHand.map((c) => c.id));
    setHandOrder((prev) => {
      const kept = prev.filter((id) => serverIds.has(id));
      const keptSet = new Set(kept);
      const added = serverHand.filter((c) => !keptSet.has(c.id)).map((c) => c.id);
      return [...kept, ...added];
    });
    setSelectedIds((prev) => prev.filter((id) => serverIds.has(id)));
    setStagedGroups((prev) =>
      prev
        .map((g) => g.filter((id) => serverIds.has(id)))
        .filter((g) => g.length > 0),
    );
  }, [me.hand]);

  // Clear staging if player already opened
  useEffect(() => {
    if (me.hasOpened && stagedGroups.length > 0) {
      setStagedGroups([]);
    }
  }, [me.hasOpened, stagedGroups.length]);

  const orderedHand = useMemo(() => {
    const map = new Map((me.hand || []).map((c) => [c.id, c]));
    return handOrder.map((id) => map.get(id)).filter((c): c is Card => Boolean(c));
  }, [me.hand, handOrder]);

  const stagedIdSet = useMemo(() => new Set(stagedGroups.flat()), [stagedGroups]);
  const visibleHand = useMemo(
    () => orderedHand.filter((c) => !stagedIdSet.has(c.id)),
    [orderedHand, stagedIdSet],
  );

  const cardById = useMemo(
    () => new Map((me.hand || []).map((c) => [c.id, c])),
    [me.hand],
  );

  const selectedCards = useMemo(
    () => selectedIds.map((id) => cardById.get(id)).filter((c): c is Card => Boolean(c)),
    [selectedIds, cardById],
  );

  const selectedMeldPreview = useMemo(() => previewMeld(selectedCards), [selectedCards]);

  const stagedSummary = useMemo(() => {
    let totalPoints = 0;
    let hasCleanRun = false;
    const items = stagedGroups.map((ids) => {
      const cards = ids.map((id) => cardById.get(id)).filter((c): c is Card => Boolean(c));
      const res = previewMeld(cards);
      if (res.valid) {
        totalPoints += res.points || 0;
        if (res.type === 'run' && res.isClean) hasCleanRun = true;
      }
      return { ids, cards, res };
    });
    const allValid = items.length > 0 && items.every((i) => i.res.valid);
    const meetsPoints = totalPoints >= match.settings.minOpenPoints;
    const meetsClean = !match.settings.requireCleanRun || hasCleanRun;
    return {
      items,
      totalPoints,
      hasCleanRun,
      canSubmitOpen: allValid && meetsPoints && meetsClean,
    };
  }, [stagedGroups, cardById, match.settings]);

  // Arrange opponents starting after me clockwise
  const opponents = useMemo(() => {
    const myIdx = match.players.findIndex((p) => p.id === currentUserId);
    const list = [];
    for (let i = 1; i < match.players.length; i++) {
      list.push(match.players[(myIdx + i) % match.players.length]);
    }
    return list;
  }, [match.players, currentUserId]);

  const runAction = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const sortBySuit = () => {
    const sorted = [...orderedHand].sort((a, b) => {
      if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
        return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
      }
      return a.rank - b.rank;
    });
    setHandOrder(sorted.map((c) => c.id));
  };

  const sortByRank = () => {
    const sorted = [...orderedHand].sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    });
    setHandOrder(sorted.map((c) => c.id));
  };

  const handleCardDrop = (targetId: string) => {
    if (!dragCardId || dragCardId === targetId) return;
    setHandOrder((prev) => {
      const next = prev.filter((id) => id !== dragCardId);
      const targetIdx = next.indexOf(targetId);
      if (targetIdx === -1) return prev;
      next.splice(targetIdx, 0, dragCardId);
      return next;
    });
    setDragCardId(null);
  };

  const handleStageSelected = () => {
    if (!selectedMeldPreview.valid) return;
    setStagedGroups((prev) => [...prev, selectedIds]);
    setSelectedIds([]);
  };

  const handleUnstageGroup = (index: number) => {
    setStagedGroups((prev) => prev.filter((_, i) => i !== index));
  };

  const handleOpenSubmit = async () => {
    if (!stagedSummary.canSubmitOpen) return;
    await runAction(async () => {
      await onOpenMelds(stagedGroups);
      setStagedGroups([]);
      setSelectedIds([]);
    });
  };

  const handleDirectLayMeld = async () => {
    if (!selectedMeldPreview.valid) return;
    await runAction(async () => {
      await onLayMeld(selectedIds);
      setSelectedIds([]);
    });
  };

  const handleDiscardSelected = async () => {
    if (selectedIds.length !== 1) return;
    await runAction(async () => {
      await onDiscard(selectedIds[0]);
      setSelectedIds([]);
    });
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const text = chatText;
    setChatText('');
    await onSendChat(text);
  };

  const canPlayPhase = isMyTurn && match.turnPhase === 'PLAY';
  const canDrawPhase = isMyTurn && match.turnPhase === 'DRAW';
  const firstCardOnTop = Boolean(
    match.firstDiscardAvailable &&
      match.firstDiscardCard &&
      match.discardTop &&
      match.firstDiscardCard.id === match.discardTop.id,
  );
  const firstCardBuried = Boolean(
    match.firstDiscardAvailable &&
      match.firstDiscardCard &&
      match.discardTop &&
      match.firstDiscardCard.id !== match.discardTop.id,
  );
  const latestRound = match.roundHistory[match.roundHistory.length - 1];

  return (
    <div className="table-shell">
      {/* Top HUD */}
      <header className="table-hud">
        <div className="hud-left">
          <span className="room-pill">Room {room.code}</span>
          <span className="round-pill">Round {match.roundNumber}</span>
          <span className="rule-pill">
            Open ≥ {match.settings.minOpenPoints}
            {match.settings.requireCleanRun ? ' + Clean Run' : ''}
          </span>
        </div>

        <div className="hud-status">
          {match.lastAction?.message || 'Game in progress'}
        </div>

        <div className="hud-right">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowRules(true)}
          >
            <BookOpen size={14} /> Rules
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowChat((v) => !v)}
          >
            <MessageSquare size={14} /> Chat ({room.chat.length})
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => runAction(onLeaveRoom)}
          >
            <LogOut size={14} /> Leave
          </button>
        </div>
      </header>

      {error && (
        <div className="table-toast-error">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main Baize Table */}
      <main className="baize-table">
        {/* Opponents row */}
        <div className="opponents-row">
          {opponents.map((opp) => {
            const active = match.currentPlayerId === opp.id && match.status === 'IN_PROGRESS';
            return (
              <div
                key={opp.id}
                className={`opponent-seat ${active ? 'is-turn' : ''} ${
                  opp.eliminated ? 'is-eliminated' : ''
                }`}
              >
                <div className="seat-header">
                  <div className="avatar-circle xs" style={{ backgroundColor: opp.avatarColor }}>
                    {opp.isBot ? <Bot size={13} /> : opp.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="opp-name">{opp.displayName}</div>
                    <div className="opp-meta">
                      <span>{opp.totalScore} pts</span>
                      {opp.hasOpened ? (
                        <span className="opened-tag">Opened ✓</span>
                      ) : (
                        <span className="unopened-tag">Closed</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="opp-cards">
                  <CardBack size="xs" count={opp.handCount} />
                  {active && <span className="turn-chip">Thinking…</span>}
                  {opp.eliminated && <span className="elim-chip">Eliminated</span>}
                </div>
              </div>
            );
          })}
        </div>

        {/* Center: Stock + Discard + Table Melds */}
        <div className="table-center">
          <div className="piles-area">
            <button
              type="button"
              className={`pile-btn ${canDrawPhase ? 'is-actionable' : ''}`}
              disabled={!canDrawPhase || busy}
              onClick={() => runAction(onDrawStock)}
            >
              <CardBack size="md" count={match.stockCount} />
              <span className="pile-label">
                {canDrawPhase ? 'Draw Stock' : `Stock (${match.stockCount})`}
              </span>
            </button>

            <div className="discard-wrapper">
              <button
                type="button"
                className={`pile-btn ${
                  canDrawPhase && match.discardTop
                    ? 'is-actionable'
                    : canPlayPhase && selectedIds.length === 1
                    ? 'is-discardable'
                    : ''
                }`}
                disabled={
                  busy ||
                  !(
                    (canDrawPhase && match.discardTop) ||
                    (canPlayPhase && selectedIds.length === 1)
                  )
                }
                onClick={() => {
                  if (canDrawPhase && match.discardTop) {
                    runAction(onDrawDiscard);
                  } else if (canPlayPhase && selectedIds.length === 1) {
                    handleDiscardSelected();
                  }
                }}
              >
                {match.discardTop ? (
                  <PlayingCard
                    card={match.discardTop}
                    size="md"
                    badge={firstCardOnTop ? '1ST FREE' : undefined}
                  />
                ) : (
                  <div className="empty-discard">Empty</div>
                )}
                <span className="pile-label">
                  {canDrawPhase && match.discardTop
                    ? firstCardOnTop
                      ? 'Take First (Free)'
                      : 'Pick Discard'
                    : canPlayPhase && selectedIds.length === 1
                    ? 'Click to Discard'
                    : `Discard (${match.discardCount})`}
                </span>
              </button>
            </div>

            {firstCardBuried && match.firstDiscardCard && (
              <button
                type="button"
                className={`pile-btn first-card-btn ${canDrawPhase ? 'is-actionable' : ''}`}
                disabled={!canDrawPhase || busy}
                onClick={() => runAction(onDrawFirstDiscard)}
                title="First served card stays freely claimable during the first cycle"
              >
                <PlayingCard card={match.firstDiscardCard} size="md" badge="1ST FREE" />
                <span className="pile-label">
                  {canDrawPhase ? 'Take First (Free)' : 'First Card'}
                </span>
              </button>
            )}
          </div>

          {/* Melds on the table */}
          <div className="table-melds-area">
            {match.tableMelds.length === 0 ? (
              <div className="empty-table-hint">
                No melds on the table yet. Open with{' '}
                <strong>{match.settings.minOpenPoints} pts</strong>
                {match.settings.requireCleanRun ? ' including a clean run (no Joker)' : ''}!
              </div>
            ) : (
              <div className="melds-grid">
                {match.tableMelds.map((meld: TableMeld) => {
                  const layoffReady =
                    canPlayPhase && me.hasOpened && canLayoffOnto(meld, selectedCards);
                  const swapReady =
                    canPlayPhase &&
                    me.hasOpened &&
                    selectedCards.length === 1 &&
                    canSwapJokerInMeld(meld, selectedCards[0]);

                  return (
                    <div
                      key={meld.id}
                      className={`meld-group ${layoffReady ? 'can-layoff' : ''} ${
                        swapReady ? 'can-swap' : ''
                      }`}
                    >
                      <div className="meld-cards-row">
                        {meld.orderedCards.map((c) => (
                          <PlayingCard key={c.id} card={c} size="xs" />
                        ))}
                      </div>
                      <div className="meld-actions-row">
                        <span className="meld-pts">
                          {meld.type === 'run' ? 'Run' : 'Set'} • {meld.points}p
                        </span>
                        {layoffReady && (
                          <button
                            type="button"
                            className="mini-action-btn"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await onLayoff(meld.id, selectedIds);
                                setSelectedIds([]);
                              })
                            }
                          >
                            + Lay Off
                          </button>
                        )}
                        {swapReady && (
                          <button
                            type="button"
                            className="mini-action-btn gold"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await onSwapJoker(meld.id, selectedIds[0]);
                                setSelectedIds([]);
                              })
                            }
                          >
                            Swap ★
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Opening Staging Bar (only shown if player hasn't opened yet and has staged groups or is playing) */}
        {!me.hasOpened && (stagedGroups.length > 0 || canPlayPhase) && (
          <div className="staging-bar">
            <div className="staging-header">
              <div>
                <strong>Opening Descente Builder</strong>
                <span className="staging-score">
                  {stagedSummary.totalPoints} / {match.settings.minOpenPoints} pts
                  {match.settings.requireCleanRun && (
                    <> • {stagedSummary.hasCleanRun ? 'Clean Run ✓' : 'Needs Clean Run'}</>
                  )}
                </span>
              </div>

              <div className="staging-buttons">
                {canPlayPhase && selectedMeldPreview.valid && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleStageSelected}
                  >
                    + Stage {selectedMeldPreview.type === 'run' ? 'Run' : 'Set'} (
                    {selectedMeldPreview.points}p)
                  </button>
                )}
                {stagedGroups.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    disabled={!canPlayPhase || !stagedSummary.canSubmitOpen || busy}
                    onClick={handleOpenSubmit}
                  >
                    <CheckCircle2 size={14} /> Open Table ({stagedSummary.totalPoints} pts)
                  </button>
                )}
              </div>
            </div>

            {stagedSummary.items.length > 0 && (
              <div className="staged-groups-list">
                {stagedSummary.items.map((item, idx) => (
                  <div key={idx} className="staged-chip">
                    <div className="staged-mini-cards">
                      {item.cards.map((c) => (
                        <PlayingCard key={c.id} card={c} size="xs" />
                      ))}
                    </div>
                    <span className="staged-pts">
                      {item.res.points}p {item.res.isClean && item.res.type === 'run' ? '★Clean' : ''}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => handleUnstageGroup(idx)}
                      title="Return cards to hand"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Player Hand Dock */}
      <footer className={`player-dock ${isMyTurn ? 'is-my-turn' : ''}`}>
        <div className="dock-toolbar">
          <div className="me-badge">
            <div className="avatar-circle xs" style={{ backgroundColor: me.avatarColor }}>
              {me.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <strong>{me.displayName}</strong>
              <small>
                {me.totalScore} pts • {me.hasOpened ? 'Opened ✓' : 'Not Opened'} •{' '}
                {isMyTurn
                  ? match.turnPhase === 'DRAW'
                    ? 'YOUR TURN: Draw a card'
                    : 'YOUR TURN: Meld or Discard'
                  : 'Waiting for opponent'}
              </small>
            </div>
          </div>

          <div className="dock-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={sortBySuit}>
              <ArrowDownUp size={13} /> Suit
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={sortByRank}>
              <Layers size={13} /> Rank
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedIds([])}
              >
                Clear ({selectedIds.length})
              </button>
            )}

            {canPlayPhase && me.hasOpened && selectedMeldPreview.valid && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={handleDirectLayMeld}
              >
                <Sparkles size={13} /> Lay {selectedMeldPreview.type === 'run' ? 'Run' : 'Set'} (
                {selectedMeldPreview.points}p)
              </button>
            )}

            {canPlayPhase && match.pickedDiscardCardId && !match.actedThisTurn && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => runAction(onCancelPickup)}
              >
                <RotateCcw size={13} /> Undo Pickup
              </button>
            )}

            {canPlayPhase && selectedIds.length === 1 && (
              <button
                type="button"
                className="btn btn-gold btn-sm"
                disabled={busy}
                onClick={handleDiscardSelected}
              >
                Discard Selected
              </button>
            )}
          </div>
        </div>

        <div className="hand-scroll">
          <div className="hand-cards">
            {visibleHand.map((card) => (
              <PlayingCard
                key={card.id}
                card={card}
                size="lg"
                selected={selectedIds.includes(card.id)}
                highlighted={card.id === match.pickedDiscardCardId}
                badge={
                  card.id === match.pickedDiscardCardId
                    ? match.pickedDiscardIsFree
                      ? '1ST FREE'
                      : 'PICKED'
                    : undefined
                }
                onClick={() => toggleSelect(card.id)}
                draggable
                onDragStart={() => setDragCardId(card.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleCardDrop(card.id)}
              />
            ))}
          </div>
        </div>
      </footer>

      {/* Chat Drawer */}
      {showChat && (
        <aside className="chat-drawer">
          <div className="drawer-head">
            <strong>Table Chat</strong>
            <button type="button" className="icon-btn" onClick={() => setShowChat(false)}>
              <X size={16} />
            </button>
          </div>
          <div className="chat-messages">
            {room.chat.map((msg) => (
              <div key={msg.id} className="chat-msg">
                <span className="chat-author" style={{ color: msg.avatarColor }}>
                  {msg.senderName}:
                </span>{' '}
                <span>{msg.text}</span>
              </div>
            ))}
          </div>
          <form onSubmit={handleSendChat} className="chat-form">
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message friends..."
              maxLength={240}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              <Send size={14} />
            </button>
          </form>
        </aside>
      )}

      {/* Rules Modal */}
      {showRules && (
        <div className="modal-backdrop" onClick={() => setShowRules(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h3>Moroccan Rami Rules</h3>
              <button type="button" className="icon-btn" onClick={() => setShowRules(false)}>
                <X size={18} />
              </button>
            </div>
            <ul className="rules-list">
              <li>
                <strong>108 Cards:</strong> Two 52-card decks + 4 Jokers. Each player starts with 14
                cards.
              </li>
              <li>
                <strong>Opening (Descente):</strong> Stage 1 or more valid melds totaling at least{' '}
                <strong>{match.settings.minOpenPoints} pts</strong>
                {match.settings.requireCleanRun
                  ? ', including at least one clean run (no Joker).'
                  : '.'}
              </li>
              <li>
                <strong>Valid Melds:</strong> Sets (3–4 cards, same rank, distinct suits) and Runs
                (3–13 consecutive cards, same suit; Ace low in A-2-3 = 1 pt, high in Q-K-A = 11 pts).
              </li>
              <li>
                <strong>First Served Card:</strong> During the first cycle around the table, the
                very first flipped card stays freely claimable by any player (no need to meld it
                immediately), even if earlier players passed and discarded over it.
              </li>
              <li>
                <strong>Lay Off & Joker Swap:</strong> After opening, select cards and click any glowing
                table meld to extend it, or swap a natural card for a Joker on the table.
              </li>
              <li>
                <strong>Rami Sec:</strong> Opening and emptying your hand in the same turn doubles
                opponents&apos; penalty points (×2)!
              </li>
              <li>
                <strong>Hand Penalties:</strong> 2–10 = face value, J/Q/K = 10, Ace = 11, Joker ={' '}
                {match.settings.jokerPenalty}.
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* Round Over / Match Over Modal */}
      {(match.status === 'ROUND_OVER' || match.status === 'MATCH_OVER') && latestRound && (
        <div className="modal-backdrop">
          <div className="modal-card wide">
            <div className="round-over-hero">
              <Trophy size={32} className="gold-icon" />
              <h2>
                {match.status === 'MATCH_OVER'
                  ? 'Match Complete!'
                  : `Round ${latestRound.roundNumber} Complete`}
              </h2>
              <p>
                {latestRound.isRamiSec ? (
                  <span className="rami-sec-banner">
                    RAMI SEC! {latestRound.winnerName} swept in one turn (×2 penalty)!
                  </span>
                ) : (
                  <>
                    <strong>{latestRound.winnerName}</strong> emptied their hand!
                  </>
                )}
              </p>
            </div>

            <table className="score-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Round Pts</th>
                  <th>Total Score</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {latestRound.breakdown.map((b) => (
                  <tr key={b.playerId} className={b.isWinner ? 'winner-row' : ''}>
                    <td>
                      <strong>{b.displayName}</strong>
                      {b.remainingCards && b.remainingCards.length > 0 && (
                        <div className="remaining-mini-cards">
                          {b.remainingCards.map((c) => (
                            <PlayingCard key={c.id} card={c} size="xs" />
                          ))}
                        </div>
                      )}
                    </td>
                    <td>{b.isWinner ? '0 (Won!)' : `+${b.roundPoints}`}</td>
                    <td>
                      <strong>{b.totalScore}</strong>
                      {match.settings.targetScore > 0 ? ` / ${match.settings.targetScore}` : ''}
                    </td>
                    <td>
                      {match.status === 'MATCH_OVER' && match.winnerId === b.playerId ? (
                        <span className="badge badge-gold">Champion</span>
                      ) : b.eliminated ? (
                        <span className="badge badge-red">Eliminated</span>
                      ) : (
                        <span className="badge badge-green">Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="modal-footer">
              {match.status === 'ROUND_OVER' && (
                <>
                  {isHost ? (
                    <button
                      type="button"
                      className="btn btn-gold"
                      disabled={busy}
                      onClick={() => runAction(onNextRound)}
                    >
                      Deal Round {match.roundNumber + 1}
                    </button>
                  ) : (
                    <span className="muted">Waiting for host to deal next round…</span>
                  )}
                </>
              )}

              {match.status === 'MATCH_OVER' && (
                <>
                  {isHost && (
                    <button
                      type="button"
                      className="btn btn-gold"
                      disabled={busy}
                      onClick={() => runAction(onPlayAgain)}
                    >
                      Back to Table Lobby (Play Again)
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => runAction(onLeaveRoom)}
                  >
                    Exit to Main Lobby
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
