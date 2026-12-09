import React, { useState } from 'react';
import { Sparkles, Users, ShieldCheck, Trophy } from 'lucide-react';
import { loginUser, registerUser } from '../api';
import type { User } from '../types';

const AVATAR_COLORS = ['#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6'];

interface AuthScreenProps {
  pendingRoomCode: string | null;
  onAuthenticated: (user: User) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ pendingRoomCode, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await loginUser({ username, password })
          : await registerUser({
              username,
              displayName: displayName.trim() || username,
              password,
              avatarColor,
            });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-layout">
      <div className="auth-hero">
        <div className="brand-pill">
          <Sparkles size={15} /> Moroccan Rami Online
        </div>
        <h1>
          Play Classic <span>Rami</span> With Your Friends
        </h1>
        <p className="auth-subtitle">
          108 cards, 14-card hands, 51-point clean-run openings, Joker swaps, and Rami Sec double
          sweeps — synced in real time across any browser.
        </p>

        <div className="feature-grid">
          <div className="feature-card">
            <Users size={18} />
            <div>
              <strong>Private Invite Links</strong>
              <span>Create a 2–4 player room and share the code or URL.</span>
            </div>
          </div>
          <div className="feature-card">
            <ShieldCheck size={18} />
            <div>
              <strong>Authentic Rules + House Options</strong>
              <span>51 or 71 pt openings, clean runs, Joker swaps, & AI bots.</span>
            </div>
          </div>
          <div className="feature-card">
            <Trophy size={18} />
            <div>
              <strong>Profiles & Match History</strong>
              <span>Track your wins, Rami Sec streaks, and group leaderboard.</span>
            </div>
          </div>
        </div>
      </div>

      <div className="auth-card">
        {pendingRoomCode && (
          <div className="invite-banner">
            You were invited to room <strong>{pendingRoomCode}</strong>. Sign in or create an account
            to join!
          </div>
        )}

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            Create Account
          </button>
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Sign In
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            <span>Username</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. yassine_99"
              required
              autoComplete="username"
            />
          </label>

          {mode === 'register' && (
            <>
              <label>
                <span>Display Name</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How friends see you at the table"
                />
              </label>

              <div className="color-picker">
                <span>Table Avatar Color</span>
                <div className="color-swatches">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch ${avatarColor === c ? 'is-active' : ''}`}
                      style={{ backgroundColor: c }}
                      onClick={() => setAvatarColor(c)}
                      aria-label={`Select color ${c}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          <label>
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 4 characters"
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>

          {error && <div className="error-banner">{error}</div>}

          <button type="submit" className="btn btn-gold btn-full" disabled={loading}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In & Play' : 'Create Account & Play'}
          </button>
        </form>
      </div>
    </div>
  );
};
