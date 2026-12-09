import React, { useEffect, useState } from 'react';
import {
  Plus,
  LogIn,
  Trophy,
  History,
  LogOut,
  Edit3,
  Check,
  Globe,
  Lock,
  Sparkles,
} from 'lucide-react';
import { fetchLeaderboard, fetchMatchHistory, updateProfile } from '../api';
import type {
  GameSettings,
  LeaderboardEntry,
  MatchHistoryItem,
  PublicRoomSummary,
  User,
} from '../types';

const AVATAR_COLORS = ['#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6'];

interface LobbyScreenProps {
  user: User;
  publicRooms: PublicRoomSummary[];
  initialJoinCode: string;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
  onCreateRoom: (settings: GameSettings, isPublic: boolean) => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  user,
  publicRooms,
  initialJoinCode,
  onUserUpdated,
  onLogout,
  onCreateRoom,
  onJoinRoom,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [tab, setTab] = useState<'play' | 'history' | 'leaderboard'>('play');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Room creation settings
  const [isPublic, setIsPublic] = useState(false);
  const [minOpenPoints, setMinOpenPoints] = useState(51);
  const [requireCleanRun, setRequireCleanRun] = useState(true);
  const [targetScore, setTargetScore] = useState(101);
  const [discardRule, setDiscardRule] = useState<'must_meld' | 'free'>('must_meld');

  // Profile editing
  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState(user.displayName);
  const [editColor, setEditColor] = useState(user.avatarColor);

  // History & Leaderboard
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);

  useEffect(() => {
    if (initialJoinCode) setJoinCode(initialJoinCode);
  }, [initialJoinCode]);

  useEffect(() => {
    if (tab === 'history') {
      setLoadingStats(true);
      fetchMatchHistory()
        .then(setHistory)
        .catch(() => {})
        .finally(() => setLoadingStats(false));
    } else if (tab === 'leaderboard') {
      setLoadingStats(true);
      fetchLeaderboard()
        .then(setLeaderboard)
        .catch(() => {})
        .finally(() => setLoadingStats(false));
    }
  }, [tab]);

  const handleCreate = async () => {
    setError(null);
    setBusy(true);
    try {
      await onCreateRoom(
        {
          minOpenPoints,
          requireCleanRun,
          jokerPenalty: 25,
          targetScore,
          discardRule,
          handSize: 14,
        },
        isPublic,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (codeToJoin?: string) => {
    const code = (codeToJoin ?? joinCode).trim().toUpperCase();
    if (!code) return;
    setError(null);
    setBusy(true);
    try {
      await onJoinRoom(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join room.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async () => {
    try {
      const updated = await updateProfile({ displayName: editName, avatarColor: editColor });
      onUserUpdated(updated);
      setEditingProfile(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    }
  };

  const winRate =
    user.gamesPlayed > 0 ? Math.round((user.gamesWon / user.gamesPlayed) * 100) : 0;

  return (
    <div className="lobby-shell">
      <header className="lobby-header">
        <div className="lobby-brand">
          <span className="brand-icon">♠</span>
          <div>
            <h2>Rami Online</h2>
            <small>Moroccan Rummy Multiplayer</small>
          </div>
        </div>

        <nav className="lobby-nav">
          <button
            type="button"
            className={tab === 'play' ? 'active' : ''}
            onClick={() => setTab('play')}
          >
            <Sparkles size={16} /> Play
          </button>
          <button
            type="button"
            className={tab === 'history' ? 'active' : ''}
            onClick={() => setTab('history')}
          >
            <History size={16} /> Match History
          </button>
          <button
            type="button"
            className={tab === 'leaderboard' ? 'active' : ''}
            onClick={() => setTab('leaderboard')}
          >
            <Trophy size={16} /> Leaderboard
          </button>
        </nav>

        <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}>
          <LogOut size={15} /> Sign Out
        </button>
      </header>

      <div className="lobby-profile-bar">
        <div className="profile-identity">
          <div className="avatar-circle" style={{ backgroundColor: user.avatarColor }}>
            {user.displayName.slice(0, 2).toUpperCase()}
          </div>
          {editingProfile ? (
            <div className="profile-edit-inline">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={24}
              />
              <div className="color-swatches compact">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch ${editColor === c ? 'is-active' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => setEditColor(c)}
                  />
                ))}
              </div>
              <button type="button" className="btn btn-gold btn-sm" onClick={handleSaveProfile}>
                <Check size={14} /> Save
              </button>
            </div>
          ) : (
            <div>
              <div className="profile-name-row">
                <strong>{user.displayName}</strong>
                <span className="muted">@{user.username}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setEditingProfile(true)}
                  title="Edit profile"
                >
                  <Edit3 size={14} />
                </button>
              </div>
              <small className="muted">Ready for a table</small>
            </div>
          )}
        </div>

        <div className="profile-stats">
          <div className="stat-pill">
            <strong>{user.gamesPlayed}</strong>
            <span>Matches</span>
          </div>
          <div className="stat-pill">
            <strong>{user.gamesWon}</strong>
            <span>Wins ({winRate}%)</span>
          </div>
          <div className="stat-pill">
            <strong>{user.roundsWon}</strong>
            <span>Rounds</span>
          </div>
          <div className="stat-pill gold">
            <strong>{user.ramiSecs}</strong>
            <span>Rami Secs</span>
          </div>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {tab === 'play' && (
        <div className="lobby-grid">
          <section className="panel-card">
            <div className="panel-title">
              <Plus size={18} />
              <h3>Create a Table</h3>
            </div>

            <div className="settings-list">
              <label className="setting-row">
                <span>Opening Requirement</span>
                <select
                  value={minOpenPoints}
                  onChange={(e) => setMinOpenPoints(Number(e.target.value))}
                >
                  <option value={51}>51 pts (Moroccan Standard)</option>
                  <option value={71}>71 pts (High Stakes)</option>
                  <option value={0}>0 pts (Casual / Open Anytime)</option>
                </select>
              </label>

              <label className="setting-row">
                <span>Require Clean Run on Opening</span>
                <input
                  type="checkbox"
                  checked={requireCleanRun}
                  onChange={(e) => setRequireCleanRun(e.target.checked)}
                />
              </label>

              <label className="setting-row">
                <span>Elimination Target Score</span>
                <select
                  value={targetScore}
                  onChange={(e) => setTargetScore(Number(e.target.value))}
                >
                  <option value={101}>101 pts (Classic Match)</option>
                  <option value={201}>201 pts (Long Match)</option>
                  <option value={0}>Single Round Only</option>
                </select>
              </label>

              <label className="setting-row">
                <span>Discard Pile Pickup</span>
                <select
                  value={discardRule}
                  onChange={(e) => setDiscardRule(e.target.value as 'must_meld' | 'free')}
                >
                  <option value="must_meld">Strict (Must meld picked card)</option>
                  <option value="free">Free (Cannot re-discard same card)</option>
                </select>
              </label>

              <label className="setting-row">
                <span>Room Visibility</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setIsPublic((v) => !v)}
                >
                  {isPublic ? (
                    <>
                      <Globe size={14} /> Public Lobby
                    </>
                  ) : (
                    <>
                      <Lock size={14} /> Private (Invite Only)
                    </>
                  )}
                </button>
              </label>
            </div>

            <button
              type="button"
              className="btn btn-gold btn-full"
              disabled={busy}
              onClick={handleCreate}
            >
              Create Room & Get Invite Link
            </button>
          </section>

          <section className="panel-card">
            <div className="panel-title">
              <LogIn size={18} />
              <h3>Join With Code</h3>
            </div>
            <p className="muted">Enter the 6-character code your friend shared with you.</p>

            <div className="join-row">
              <input
                type="text"
                className="code-input"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. K7M4PX"
                maxLength={8}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !joinCode.trim()}
                onClick={() => handleJoin()}
              >
                Join Room
              </button>
            </div>

            <div className="public-rooms-box">
              <h4>Open Public Tables ({publicRooms.length})</h4>
              {publicRooms.length === 0 ? (
                <p className="muted small">
                  No public tables waiting right now. Create one or join by private code!
                </p>
              ) : (
                <div className="public-rooms-list">
                  {publicRooms.map((r) => (
                    <div key={r.code} className="public-room-item">
                      <div>
                        <strong>{r.hostName}&apos;s Table</strong>
                        <small>
                          Code: {r.code} • {r.playerCount}/4 players • Open {r.settings.minOpenPoints}
                          pts
                        </small>
                      </div>
                      <button
                        type="button"
                        className="btn btn-gold btn-sm"
                        onClick={() => handleJoin(r.code)}
                      >
                        Join
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {tab === 'history' && (
        <section className="panel-card">
          <h3>Your Recent Matches</h3>
          {loadingStats ? (
            <p className="muted">Loading match history...</p>
          ) : history.length === 0 ? (
            <p className="muted">No completed matches yet. Start a table with friends or bots!</p>
          ) : (
            <div className="history-list">
              {history.map((m) => (
                <div key={m.id} className="history-item">
                  <div className="history-meta">
                    <strong>
                      Room {m.roomCode} • Winner: {m.winnerName}
                    </strong>
                    <small>
                      {m.roundsCount} round(s) • {new Date(m.createdAt).toLocaleString()}
                    </small>
                  </div>
                  <div className="history-players">
                    {m.players.map((p, idx) => (
                      <span
                        key={`${m.id}-${idx}`}
                        className={`history-chip ${p.isWinner ? 'is-winner' : ''}`}
                      >
                        {p.displayName}: {p.finalScore} pts
                        {p.ramiSecCount > 0 ? ` (${p.ramiSecCount}★)` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'leaderboard' && (
        <section className="panel-card">
          <h3>Top Rami Players</h3>
          {loadingStats ? (
            <p className="muted">Loading leaderboard...</p>
          ) : leaderboard.length === 0 ? (
            <p className="muted">Complete a match to appear on the leaderboard!</p>
          ) : (
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th>Wins</th>
                  <th>Matches</th>
                  <th>Rounds Won</th>
                  <th>Rami Secs</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((entry, idx) => (
                  <tr key={entry.id}>
                    <td>{idx + 1}</td>
                    <td>
                      <div className="lb-player">
                        <span
                          className="avatar-dot"
                          style={{ backgroundColor: entry.avatarColor }}
                        />
                        <span>{entry.displayName}</span>
                        <small className="muted">@{entry.username}</small>
                      </div>
                    </td>
                    <td>
                      <strong>{entry.gamesWon}</strong>
                    </td>
                    <td>{entry.gamesPlayed}</td>
                    <td>{entry.roundsWon}</td>
                    <td>{entry.ramiSecs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
};
