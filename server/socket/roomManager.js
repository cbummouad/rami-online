import { getUserByToken } from '../auth.js';
import { recordCompletedMatch } from '../db.js';
import {
  DEFAULT_SETTINGS,
  createMatch,
  drawFromStock,
  drawFromDiscard,
  drawFirstDiscard,
  cancelDiscardPickup,
  openMelds,
  layMeld,
  layoffCards,
  swapJoker,
  discardCard,
  startNextRound,
  serializeForPlayer,
} from '../game/engine.js';
import { playBotTurn } from '../game/bot.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['Atlas Bot', 'Zellij Bot', 'Casablanca Bot', 'Toubkal Bot'];
const BOT_COLORS = ['#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899'];

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `RM${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

export function setupSocketServer(io) {
  const rooms = new Map(); // code -> room
  const userToRoom = new Map(); // userId -> roomCode

  function serializeRoomForUser(room, userId) {
    return {
      code: room.code,
      hostId: room.hostId,
      isPublic: room.isPublic,
      settings: room.settings,
      inGame: Boolean(room.match),
      members: room.members.map((m) => ({
        id: m.id,
        username: m.username,
        displayName: m.displayName,
        avatarColor: m.avatarColor,
        isBot: m.isBot,
        ready: m.ready,
        connected: m.connected,
      })),
      chat: room.chat.slice(-40),
      match: room.match ? serializeForPlayer(room.match, userId) : null,
    };
  }

  function broadcastRoom(room) {
    for (const member of room.members) {
      if (member.isBot || !member.socketId) continue;
      const targetSocket = io.sockets.sockets.get(member.socketId);
      if (targetSocket) {
        targetSocket.emit('room:state', serializeRoomForUser(room, member.id));
      }
    }
    broadcastPublicRooms();
  }

  function broadcastPublicRooms() {
    const publicList = [];
    for (const room of rooms.values()) {
      if (room.isPublic && !room.match && room.members.length < 4) {
        const host = room.members.find((m) => m.id === room.hostId);
        publicList.push({
          code: room.code,
          hostName: host?.displayName || 'Player',
          playerCount: room.members.length,
          settings: room.settings,
        });
      }
    }
    io.emit('lobby:publicRooms', publicList);
  }

  function checkAndRecordMatch(room) {
    if (!room.match || room.match.status !== 'MATCH_OVER' || room.recordedMatch) return;
    room.recordedMatch = true;
    try {
      recordCompletedMatch({ roomCode: room.code, match: room.match });
    } catch (err) {
      console.error('Failed to record completed match:', err);
    }
  }

  function scheduleBotIfNeeded(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (!room.match || room.match.status !== 'IN_PROGRESS') return;

    const current = room.match.players[room.match.currentPlayerIndex];
    if (!current || !current.isBot) return;

    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!room.match || room.match.status !== 'IN_PROGRESS') return;
      const cur = room.match.players[room.match.currentPlayerIndex];
      if (!cur || !cur.isBot) return;

      try {
        playBotTurn(room.match, cur.id);
        checkAndRecordMatch(room);
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
      } catch (err) {
        console.error('Bot turn error:', err);
      }
    }, 850);
  }

  function cleanupMemberLeave(userId, forceRemoveFromGame = false) {
    const code = userToRoom.get(userId);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) {
      userToRoom.delete(userId);
      return;
    }

    const member = room.members.find((m) => m.id === userId);
    if (!member) {
      userToRoom.delete(userId);
      return;
    }

    if (room.match && !forceRemoveFromGame && room.match.status !== 'MATCH_OVER') {
      member.connected = false;
      member.socketId = null;
      broadcastRoom(room);
      return;
    }

    // Remove from room
    room.members = room.members.filter((m) => m.id !== userId);
    userToRoom.delete(userId);

    const humansLeft = room.members.filter((m) => !m.isBot);
    if (humansLeft.length === 0) {
      if (room.botTimer) clearTimeout(room.botTimer);
      rooms.delete(code);
      broadcastPublicRooms();
      return;
    }

    if (room.hostId === userId) {
      room.hostId = humansLeft[0].id;
    }
    broadcastRoom(room);
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const user = getUserByToken(token);
    if (!user) {
      return next(new Error('Authentication required.'));
    }
    socket.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.user;

    // Check if user already belongs to an active room (reconnection)
    const existingCode = userToRoom.get(user.id);
    if (existingCode && rooms.has(existingCode)) {
      const room = rooms.get(existingCode);
      const member = room.members.find((m) => m.id === user.id);
      if (member) {
        member.connected = true;
        member.socketId = socket.id;
        member.displayName = user.displayName;
        member.avatarColor = user.avatarColor;
        socket.join(`room:${room.code}`);
        socket.emit('room:state', serializeRoomForUser(room, user.id));
        broadcastRoom(room);
      }
    }

    // Send initial public rooms
    socket.on('lobby:getPublicRooms', (_payload, ack) => {
      const publicList = [];
      for (const room of rooms.values()) {
        if (room.isPublic && !room.match && room.members.length < 4) {
          const host = room.members.find((m) => m.id === room.hostId);
          publicList.push({
            code: room.code,
            hostName: host?.displayName || 'Player',
            playerCount: room.members.length,
            settings: room.settings,
          });
        }
      }
      if (typeof ack === 'function') ack({ ok: true, rooms: publicList });
    });

    socket.on('room:create', (payload, ack) => {
      try {
        if (userToRoom.has(user.id)) {
          cleanupMemberLeave(user.id, true);
        }
        const code = generateRoomCode(rooms);
        const settings = {
          ...DEFAULT_SETTINGS,
          ...(payload?.settings || {}),
        };
        const room = {
          code,
          hostId: user.id,
          isPublic: Boolean(payload?.isPublic),
          settings,
          members: [
            {
              id: user.id,
              username: user.username,
              displayName: user.displayName,
              avatarColor: user.avatarColor,
              isBot: false,
              ready: true,
              connected: true,
              socketId: socket.id,
            },
          ],
          chat: [],
          match: null,
          recordedMatch: false,
          botTimer: null,
        };
        rooms.set(code, room);
        userToRoom.set(user.id, code);
        socket.join(`room:${code}`);
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true, room: serializeRoomForUser(room, user.id) });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:join', (payload, ack) => {
      try {
        const code = String(payload?.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          throw new Error(`Room "${code}" not found.`);
        }

        const existingMember = room.members.find((m) => m.id === user.id);
        if (existingMember) {
          existingMember.connected = true;
          existingMember.socketId = socket.id;
          existingMember.displayName = user.displayName;
          existingMember.avatarColor = user.avatarColor;
          userToRoom.set(user.id, code);
          socket.join(`room:${code}`);
          broadcastRoom(room);
          if (typeof ack === 'function') ack({ ok: true, room: serializeRoomForUser(room, user.id) });
          return;
        }

        if (room.match) {
          throw new Error('This match has already started.');
        }
        if (room.members.length >= 4) {
          throw new Error('Room is full (max 4 players).');
        }

        if (userToRoom.has(user.id) && userToRoom.get(user.id) !== code) {
          cleanupMemberLeave(user.id, true);
        }

        room.members.push({
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          isBot: false,
          ready: false,
          connected: true,
          socketId: socket.id,
        });
        userToRoom.set(user.id, code);
        socket.join(`room:${code}`);
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true, room: serializeRoomForUser(room, user.id) });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:leave', (_payload, ack) => {
      const code = userToRoom.get(user.id);
      if (code) socket.leave(`room:${code}`);
      cleanupMemberLeave(user.id, true);
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('room:ready', (_payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room || room.match) throw new Error('Cannot change ready state right now.');
        const member = room.members.find((m) => m.id === user.id);
        if (!member) throw new Error('Not in room.');
        member.ready = !member.ready;
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:updateSettings', (payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room || room.match) throw new Error('Cannot change settings after game start.');
        if (room.hostId !== user.id) throw new Error('Only the host can change room settings.');

        if (typeof payload?.isPublic === 'boolean') {
          room.isPublic = payload.isPublic;
        }
        if (payload?.settings) {
          room.settings = {
            ...room.settings,
            ...payload.settings,
          };
        }
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:addBot', (_payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room || room.match) throw new Error('Cannot add bots right now.');
        if (room.hostId !== user.id) throw new Error('Only the host can add bots.');
        if (room.members.length >= 4) throw new Error('Room is full (4 players max).');

        const botIndex = room.members.filter((m) => m.isBot).length;
        const botId = `bot-${room.code}-${Date.now()}-${botIndex}`;
        room.members.push({
          id: botId,
          username: `bot_${botIndex + 1}`,
          displayName: BOT_NAMES[botIndex % BOT_NAMES.length],
          avatarColor: BOT_COLORS[botIndex % BOT_COLORS.length],
          isBot: true,
          ready: true,
          connected: true,
          socketId: null,
        });
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:removeBot', (payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room || room.match) throw new Error('Cannot remove bots right now.');
        if (room.hostId !== user.id) throw new Error('Only the host can remove bots.');
        room.members = room.members.filter((m) => !(m.isBot && m.id === payload?.botId));
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:start', (_payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room) throw new Error('Room not found.');
        if (room.hostId !== user.id) throw new Error('Only the host can start the match.');
        if (room.members.length < 2) throw new Error('Need at least 2 players (or add a Bot) to start.');
        const unready = room.members.filter((m) => !m.isBot && m.id !== room.hostId && !m.ready);
        if (unready.length > 0) {
          throw new Error(`Waiting for ${unready.map((u) => u.displayName).join(', ')} to click Ready.`);
        }

        room.recordedMatch = false;
        room.match = createMatch(room.members, room.settings);
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('room:chat', (payload, ack) => {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room) throw new Error('Not in a room.');
        const text = String(payload?.text || '').trim().slice(0, 240);
        if (!text) throw new Error('Empty message.');

        room.chat.push({
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          senderId: user.id,
          senderName: user.displayName,
          avatarColor: user.avatarColor,
          text,
          timestamp: new Date().toISOString(),
        });
        if (room.chat.length > 60) room.chat = room.chat.slice(-60);
        broadcastRoom(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    // Game actions
    function runGameAction(ack, fn) {
      try {
        const room = rooms.get(userToRoom.get(user.id));
        if (!room || !room.match) throw new Error('No active match.');
        fn(room);
        checkAndRecordMatch(room);
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    }

    socket.on('game:drawStock', (_p, ack) => {
      runGameAction(ack, (room) => drawFromStock(room.match, user.id));
    });

    socket.on('game:drawDiscard', (_p, ack) => {
      runGameAction(ack, (room) => drawFromDiscard(room.match, user.id));
    });

    socket.on('game:drawFirstDiscard', (_p, ack) => {
      runGameAction(ack, (room) => drawFirstDiscard(room.match, user.id));
    });

    socket.on('game:cancelPickup', (_p, ack) => {
      runGameAction(ack, (room) => cancelDiscardPickup(room.match, user.id));
    });

    socket.on('game:openMelds', (payload, ack) => {
      runGameAction(ack, (room) => openMelds(room.match, user.id, payload?.groups || []));
    });

    socket.on('game:layMeld', (payload, ack) => {
      runGameAction(ack, (room) => layMeld(room.match, user.id, payload?.cardIds || []));
    });

    socket.on('game:layoff', (payload, ack) => {
      runGameAction(ack, (room) =>
        layoffCards(room.match, user.id, payload?.targetMeldId, payload?.cardIds || []),
      );
    });

    socket.on('game:swapJoker', (payload, ack) => {
      runGameAction(ack, (room) =>
        swapJoker(room.match, user.id, payload?.targetMeldId, payload?.cardId),
      );
    });

    socket.on('game:discard', (payload, ack) => {
      runGameAction(ack, (room) => discardCard(room.match, user.id, payload?.cardId));
    });

    socket.on('game:nextRound', (_p, ack) => {
      runGameAction(ack, (room) => {
        if (room.hostId !== user.id) throw new Error('Only the host can start the next round.');
        startNextRound(room.match);
      });
    });

    socket.on('game:playAgain', (_p, ack) => {
      runGameAction(ack, (room) => {
        if (room.hostId !== user.id) throw new Error('Only the host can return to the room lobby.');
        room.match = null;
        room.recordedMatch = false;
        for (const m of room.members) {
          m.ready = m.isBot || m.id === room.hostId;
        }
      });
    });

    socket.on('disconnect', () => {
      cleanupMemberLeave(user.id, false);
    });
  });
}
