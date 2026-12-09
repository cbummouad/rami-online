import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';

export function createMatchesRouter() {
  const router = express.Router();

  // Recent matches for the signed-in user
  router.get('/history', requireAuth, (req, res) => {
    const matches = db
      .prepare(
        `SELECT DISTINCT m.id, m.room_code, m.winner_user_id, m.winner_name, m.rounds_count, m.settings_json, m.created_at
         FROM matches m
         JOIN match_players mp ON mp.match_id = m.id
         WHERE mp.user_id = ?
         ORDER BY m.created_at DESC
         LIMIT 25`,
      )
      .all(req.user.id);

    const playersStmt = db.prepare(
      `SELECT user_id, display_name, is_bot, final_score, rounds_won, rami_sec_count, is_winner
       FROM match_players
       WHERE match_id = ?
       ORDER BY final_score ASC`,
    );

    const enriched = matches.map((m) => ({
      id: m.id,
      roomCode: m.room_code,
      winnerUserId: m.winner_user_id,
      winnerName: m.winner_name,
      roundsCount: m.rounds_count,
      settings: JSON.parse(m.settings_json),
      createdAt: m.created_at,
      players: playersStmt.all(m.id).map((p) => ({
        userId: p.user_id,
        displayName: p.display_name,
        isBot: Boolean(p.is_bot),
        finalScore: p.final_score,
        roundsWon: p.rounds_won,
        ramiSecCount: p.rami_sec_count,
        isWinner: Boolean(p.is_winner),
      })),
    }));

    res.json({ matches: enriched });
  });

  // Global player leaderboard
  router.get('/leaderboard', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, username, display_name, avatar_color, games_played, games_won, rounds_won, rami_secs, total_penalty_points
         FROM users
         WHERE games_played > 0
         ORDER BY games_won DESC, rami_secs DESC, games_played ASC
         LIMIT 20`,
      )
      .all();

    res.json({
      leaderboard: rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarColor: r.avatar_color,
        gamesPlayed: r.games_played,
        gamesWon: r.games_won,
        roundsWon: r.rounds_won,
        ramiSecs: r.rami_secs,
        totalPenaltyPoints: r.total_penalty_points,
      })),
    });
  });

  return router;
}
