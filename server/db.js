import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
const dbPath =
  process.env.RAMI_DB_PATH ||
  (process.env.RAILWAY_VOLUME_MOUNT_PATH
    ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'rami.db')
    : path.join(dataDir, 'rami.db'));

const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#10b981',
    games_played INTEGER NOT NULL DEFAULT 0,
    games_won INTEGER NOT NULL DEFAULT 0,
    rounds_won INTEGER NOT NULL DEFAULT 0,
    rami_secs INTEGER NOT NULL DEFAULT 0,
    total_penalty_points INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL,
    winner_user_id TEXT,
    winner_name TEXT NOT NULL,
    rounds_count INTEGER NOT NULL,
    settings_json TEXT NOT NULL,
    round_history_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS match_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id TEXT,
    display_name TEXT NOT NULL,
    is_bot INTEGER NOT NULL DEFAULT 0,
    final_score INTEGER NOT NULL,
    rounds_won INTEGER NOT NULL DEFAULT 0,
    rami_sec_count INTEGER NOT NULL DEFAULT 0,
    is_winner INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id);
  CREATE INDEX IF NOT EXISTS idx_matches_created ON matches(created_at DESC);
`);

export function recordCompletedMatch({ roomCode, match }) {
  const matchId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const winner = match.players.find((p) => p.id === match.winnerId);

  const insertMatch = db.prepare(`
    INSERT INTO matches (id, room_code, winner_user_id, winner_name, rounds_count, settings_json, round_history_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPlayer = db.prepare(`
    INSERT INTO match_players (match_id, user_id, display_name, is_bot, final_score, rounds_won, rami_sec_count, is_winner)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateUserStats = db.prepare(`
    UPDATE users
    SET games_played = games_played + 1,
        games_won = games_won + ?,
        rounds_won = rounds_won + ?,
        rami_secs = rami_secs + ?,
        total_penalty_points = total_penalty_points + ?
    WHERE id = ?
  `);

  db.exec('BEGIN');
  try {
    insertMatch.run(
      matchId,
      roomCode,
      winner && !winner.isBot ? winner.id : null,
      winner ? winner.displayName : 'Unknown',
      match.roundNumber,
      JSON.stringify(match.settings),
      JSON.stringify(match.roundHistory),
      now,
    );

    for (const p of match.players) {
      const isWinner = p.id === match.winnerId ? 1 : 0;
      insertPlayer.run(
        matchId,
        p.isBot ? null : p.id,
        p.displayName,
        p.isBot ? 1 : 0,
        p.totalScore,
        p.roundsWon || 0,
        p.ramiSecCount || 0,
        isWinner,
      );

      if (!p.isBot) {
        updateUserStats.run(
          isWinner,
          p.roundsWon || 0,
          p.ramiSecCount || 0,
          p.totalScore,
          p.id,
        );
      }
    }

    db.exec('COMMIT');
    return matchId;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
