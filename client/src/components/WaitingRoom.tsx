import React, { useState } from 'react';
import {
  Copy,
  Check,
  Bot,
  Crown,
  Play,
  LogOut,
  Send,
  Trash2,
  UserCheck,
  Clock,
} from 'lucide-react';
import type { RoomState } from '../types';

interface WaitingRoomProps {
  room: RoomState;
  currentUserId: string;
  onToggleReady: () => Promise<void>;
  onAddBot: () => Promise<void>;
  onRemoveBot: (botId: string) => Promise<void>;
  onStartGame: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onSendChat: (text: string) => Promise<void>;
}

export const WaitingRoom: React.FC<WaitingRoomProps> = ({
  room,
  currentUserId,
  onToggleReady,
  onAddBot,
  onRemoveBot,
  onStartGame,
  onLeaveRoom,
  onSendChat,
}) => {
  const [copied, setCopied] = useState(false);
  const [chatText, setChatText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isHost = room.hostId === currentUserId;
  const me = room.members.find((m) => m.id === currentUserId);
  const inviteUrl = `${window.location.origin}?room=${room.code}`;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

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

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    const text = chatText;
    setChatText('');
    try {
      await onSendChat(text);
    } catch {
      // ignore
    }
  };

  return (
    <div className="waiting-shell">
      <header className="waiting-header">
        <div>
          <span className="pill-label">Table Room</span>
          <div className="room-code-hero">
            <h2>{room.code}</h2>
            <button type="button" className="btn btn-gold btn-sm" onClick={copyInvite}>
              {copied ? (
                <>
                  <Check size={14} /> Link Copied!
                </>
              ) : (
                <>
                  <Copy size={14} /> Copy Invite Link
                </>
              )}
            </button>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => runAction(onLeaveRoom)}
          disabled={busy}
        >
          <LogOut size={15} /> Leave Table
        </button>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <div className="waiting-grid">
        <section className="panel-card">
          <div className="section-head">
            <h3>Players ({room.members.length}/4)</h3>
            {isHost && room.members.length < 4 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => runAction(onAddBot)}
                disabled={busy}
              >
                <Bot size={14} /> + Add AI Bot
              </button>
            )}
          </div>

          <div className="seat-list">
            {room.members.map((m) => (
              <div key={m.id} className="seat-card">
                <div className="seat-left">
                  <div className="avatar-circle sm" style={{ backgroundColor: m.avatarColor }}>
                    {m.isBot ? <Bot size={16} /> : m.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="seat-name">
                      <strong>{m.displayName}</strong>
                      {m.id === room.hostId && (
                        <span className="badge badge-gold">
                          <Crown size={11} /> Host
                        </span>
                      )}
                      {m.isBot && <span className="badge badge-blue">Bot</span>}
                    </div>
                    <small className="muted">@{m.username}</small>
                  </div>
                </div>

                <div className="seat-right">
                  {m.ready ? (
                    <span className="status-pill ready">
                      <UserCheck size={13} /> Ready
                    </span>
                  ) : (
                    <span className="status-pill waiting">
                      <Clock size={13} /> Waiting
                    </span>
                  )}
                  {isHost && m.isBot && (
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => runAction(() => onRemoveBot(m.id))}
                      title="Remove bot"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="waiting-rules-summary">
            <span>
              Open: <strong>{room.settings.minOpenPoints} pts</strong>
            </span>
            <span>
              Clean Run: <strong>{room.settings.requireCleanRun ? 'Required' : 'Optional'}</strong>
            </span>
            <span>
              Target:{' '}
              <strong>
                {room.settings.targetScore === 0
                  ? 'Single Round'
                  : `${room.settings.targetScore} pts`}
              </strong>
            </span>
            <span>
              Discard Pickup:{' '}
              <strong>
                {room.settings.discardRule === 'must_meld' ? 'Must Meld' : 'Free'}
              </strong>
            </span>
          </div>

          <div className="waiting-actions">
            {!isHost && me && (
              <button
                type="button"
                className={`btn ${me.ready ? 'btn-ghost' : 'btn-gold'} btn-full`}
                onClick={() => runAction(onToggleReady)}
                disabled={busy}
              >
                {me.ready ? 'Cancel Ready' : 'Click Ready to Play'}
              </button>
            )}

            {isHost && (
              <button
                type="button"
                className="btn btn-gold btn-full"
                onClick={() => runAction(onStartGame)}
                disabled={busy || room.members.length < 2}
              >
                <Play size={16} /> Start Moroccan Rami Match
              </button>
            )}
          </div>
        </section>

        <section className="panel-card chat-panel">
          <h3>Table Chat</h3>
          <div className="chat-messages">
            {room.chat.length === 0 ? (
              <p className="muted small">Say salam to your friends while waiting for the deal!</p>
            ) : (
              room.chat.map((msg) => (
                <div key={msg.id} className="chat-msg">
                  <span className="chat-author" style={{ color: msg.avatarColor }}>
                    {msg.senderName}:
                  </span>{' '}
                  <span>{msg.text}</span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendChat} className="chat-form">
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Write a message..."
              maxLength={240}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              <Send size={14} />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
