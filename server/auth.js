import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { db } from './db.js';

const SESSION_TTL_DAYS = 30;
const AVATAR_COLORS = ['#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6'];

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    gamesPlayed: row.games_played,
    gamesWon: row.games_won,
    roundsWon: row.rounds_won,
    ramiSecs: row.rami_secs,
    totalPenaltyPoints: row.total_penalty_points,
    createdAt: row.created_at,
  };
}

function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 86400 * 1000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now.toISOString(),
    expires.toISOString(),
  );
  return token;
}

export function getUserByToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
    )
    .get(token, new Date().toISOString());
  return sanitizeUser(row);
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.user = user;
  req.token = token;
  next();
}

export function createAuthRouter() {
  const router = express.Router();

  router.post('/register', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const displayName = String(req.body?.displayName || username).trim();
    const password = String(req.body?.password || '');
    const avatarColor = AVATAR_COLORS.includes(req.body?.avatarColor)
      ? req.body.avatarColor
      : AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return res.status(400).json({
        error: 'Username must be 3–20 characters (letters, numbers, or underscores).',
      });
    }
    if (displayName.length < 2 || displayName.length > 24) {
      return res.status(400).json({ error: 'Display name must be 2–24 characters.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const hash = hashPassword(password);

    db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, avatar_color, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, username, displayName, hash, avatarColor, now);

    const token = createSession(id);
    const user = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
    res.status(201).json({ token, user });
  });

  router.post('/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const token = createSession(row.id);
    res.json({ token, user: sanitizeUser(row) });
  });

  router.post('/logout', requireAuth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  router.patch('/profile', requireAuth, (req, res) => {
    const displayName = String(req.body?.displayName || req.user.displayName).trim();
    const avatarColor = AVATAR_COLORS.includes(req.body?.avatarColor)
      ? req.body.avatarColor
      : req.user.avatarColor;

    if (displayName.length < 2 || displayName.length > 24) {
      return res.status(400).json({ error: 'Display name must be 2–24 characters.' });
    }

    db.prepare('UPDATE users SET display_name = ?, avatar_color = ? WHERE id = ?').run(
      displayName,
      avatarColor,
      req.user.id,
    );

    const updated = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id));
    res.json({ user: updated });
  });

  return router;
}
