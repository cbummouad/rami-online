import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { Server } from 'socket.io';
import { io as ioClient } from '../../client/node_modules/socket.io-client/build/esm/index.js';

const tmpDb = path.join(os.tmpdir(), `rami-test-${Date.now()}.db`);
process.env.RAMI_DB_PATH = tmpDb;

const { db, recordCompletedMatch } = await import('../db.js');
const { createAuthRouter } = await import('../auth.js');
const { createMatchesRouter } = await import('../routes/matches.js');
const { setupSocketServer } = await import('../socket/roomManager.js');

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter());
  app.use('/api/matches', createMatchesRouter());

  const server = http.createServer(app);
  const io = new Server(server);
  setupSocketServer(io);

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            io.close();
            server.close(() => done());
          }),
      });
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (res) => {
      if (res?.ok) resolve(res);
      else reject(new Error(res?.error || 'Socket ack error'));
    });
  });
}

test('Auth, SQLite match history, and Socket.IO multiplayer room flow', async () => {
  const srv = await startTestServer();
  let s1;
  let s2;

  try {
    // 1. Register two users
    const r1 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'karim_1', displayName: 'Karim', password: 'secret' }),
    });
    assert.equal(r1.status, 201);
    const u1 = await r1.json();

    const r2 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'salma_2', displayName: 'Salma', password: 'secret' }),
    });
    assert.equal(r2.status, 201);
    const u2 = await r2.json();

    // Duplicate registration should return 409
    const dup = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'karim_1', displayName: 'Karim', password: 'secret' }),
    });
    assert.equal(dup.status, 409);

    // 2. Connect both via Socket.IO
    s1 = ioClient(srv.baseUrl, { auth: { token: u1.token } });
    s2 = ioClient(srv.baseUrl, { auth: { token: u2.token } });
    await Promise.all([
      new Promise((res) => s1.on('connect', res)),
      new Promise((res) => s2.on('connect', res)),
    ]);

    // 3. Create room as Karim, join as Salma
    const created = await emitAck(s1, 'room:create', { isPublic: true });
    const code = created.room.code;
    assert.equal(code.length, 6);

    const joined = await emitAck(s2, 'room:join', { code });
    assert.equal(joined.room.members.length, 2);

    await emitAck(s2, 'room:ready');
    await emitAck(s1, 'room:start');

    // Wait briefly for room:state with match
    const state1 = await new Promise((res) => {
      s1.once('room:state', (st) => res(st));
      // Also trigger a no-op or wait if already emitted: fetch via reconnect check isn't needed if listener attached before start,
      // so let's inspect via s2 turn!
      setTimeout(() => res(null), 150);
    });
    void state1;

    // Salma is seat 1 (first after dealer 0), so Salma draws and discards
    await emitAck(s2, 'game:drawStock');
    // Get Salma's hand via a fresh room:join (reconnect state)
    const reconnect = await emitAck(s2, 'room:join', { code });
    const salmaMatch = reconnect.room.match;
    assert.equal(salmaMatch.status, 'IN_PROGRESS');
    const salmaPlayer = salmaMatch.players.find((p) => p.id === u2.user.id);
    assert.equal(salmaPlayer.hand.length, 15);

    await emitAck(s2, 'game:discard', { cardId: salmaPlayer.hand[0].id });

    // 4. Record a completed match and verify history & leaderboard endpoints
    recordCompletedMatch({
      roomCode: code,
      match: {
        winnerId: u1.user.id,
        roundNumber: 2,
        settings: { minOpenPoints: 51 },
        roundHistory: [],
        players: [
          { id: u1.user.id, displayName: 'Karim', isBot: false, totalScore: 12, roundsWon: 2, ramiSecCount: 1 },
          { id: u2.user.id, displayName: 'Salma', isBot: false, totalScore: 108, roundsWon: 0, ramiSecCount: 0 },
        ],
      },
    });

    const histRes = await fetch(`${srv.baseUrl}/api/matches/history`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(histRes.status, 200);
    const histData = await histRes.json();
    assert.equal(histData.matches.length, 1);
    assert.equal(histData.matches[0].winnerName, 'Karim');

    const lbRes = await fetch(`${srv.baseUrl}/api/matches/leaderboard`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(lbRes.status, 200);
    const lbData = await lbRes.json();
    assert.equal(lbData.leaderboard[0].username, 'karim_1');
    assert.equal(lbData.leaderboard[0].ramiSecs, 1);
  } finally {
    if (s1) s1.disconnect();
    if (s2) s2.disconnect();
    await srv.close();
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
    }
  }
});
