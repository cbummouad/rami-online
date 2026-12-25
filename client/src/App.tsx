import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { fetchMe, getStoredToken, logoutUser } from './api';
import { AuthScreen } from './components/AuthScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { WaitingRoom } from './components/WaitingRoom';
import { GameTable } from './components/GameTable';
import type { GameSettings, PublicRoomSummary, RoomState, User } from './types';

function emitAck<T = unknown>(socket: Socket | null, event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      reject(new Error('Not connected to game server.'));
      return;
    }
    socket.emit(event, payload, (res: { ok: boolean; error?: string } & T) => {
      if (res && res.ok) {
        resolve(res);
      } else {
        reject(new Error(res?.error || 'Request failed.'));
      }
    });
  });
}

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase() : null;
  });

  const socketRef = useRef<Socket | null>(null);
  const autoJoinedRef = useRef(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const refreshProfile = useCallback(() => {
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setRoom(null);
      autoJoinedRef.current = false;
      return;
    }

    const token = getStoredToken();
    const socket = io({
      auth: { token },
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('lobby:getPublicRooms', {}, (res: { ok: boolean; rooms?: PublicRoomSummary[] }) => {
        if (res?.ok && res.rooms) setPublicRooms(res.rooms);
      });

      if (pendingRoomCode && !autoJoinedRef.current) {
        autoJoinedRef.current = true;
        socket.emit('room:join', { code: pendingRoomCode }, (res: { ok: boolean; room?: RoomState }) => {
          if (res?.ok && res.room) {
            setRoom(res.room);
            setPendingRoomCode(null);
            window.history.replaceState({}, '', window.location.pathname);
          }
        });
      }
    });

    socket.on('room:state', (nextRoom: RoomState) => {
      setRoom(nextRoom);
      if (nextRoom.match?.status === 'MATCH_OVER') {
        refreshProfile();
      }
    });

    socket.on('lobby:publicRooms', (list: PublicRoomSummary[]) => {
      setPublicRooms(list);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id]);

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setRoom(null);
  };

  const handleCreateRoom = async (settings: GameSettings, isPublic: boolean) => {
    const res = await emitAck<{ room: RoomState }>(socketRef.current, 'room:create', {
      settings,
      isPublic,
    });
    setRoom(res.room);
  };

  const handleJoinRoom = async (code: string) => {
    const res = await emitAck<{ room: RoomState }>(socketRef.current, 'room:join', { code });
    setRoom(res.room);
    setPendingRoomCode(null);
  };

  const handleLeaveRoom = async () => {
    await emitAck(socketRef.current, 'room:leave');
    setRoom(null);
    refreshProfile();
  };

  if (checkingAuth) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Connecting to Rami Online…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        pendingRoomCode={pendingRoomCode}
        onAuthenticated={(u) => setUser(u)}
      />
    );
  }

  if (!room) {
    return (
      <LobbyScreen
        user={user}
        publicRooms={publicRooms}
        initialJoinCode={pendingRoomCode || ''}
        onUserUpdated={setUser}
        onLogout={handleLogout}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
      />
    );
  }

  if (!room.match) {
    return (
      <WaitingRoom
        room={room}
        currentUserId={user.id}
        onToggleReady={() => emitAck(socketRef.current, 'room:ready')}
        onAddBot={() => emitAck(socketRef.current, 'room:addBot')}
        onRemoveBot={(botId) => emitAck(socketRef.current, 'room:removeBot', { botId })}
        onStartGame={() => emitAck(socketRef.current, 'room:start')}
        onLeaveRoom={handleLeaveRoom}
        onSendChat={(text) => emitAck(socketRef.current, 'room:chat', { text })}
      />
    );
  }

  return (
    <GameTable
      room={room}
      currentUserId={user.id}
      onDrawStock={() => emitAck(socketRef.current, 'game:drawStock')}
      onDrawDiscard={() => emitAck(socketRef.current, 'game:drawDiscard')}
      onDrawFirstDiscard={() => emitAck(socketRef.current, 'game:drawFirstDiscard')}
      onCancelPickup={() => emitAck(socketRef.current, 'game:cancelPickup')}
      onOpenMelds={(groups) => emitAck(socketRef.current, 'game:openMelds', { groups })}
      onLayMeld={(cardIds) => emitAck(socketRef.current, 'game:layMeld', { cardIds })}
      onLayoff={(targetMeldId, cardIds) =>
        emitAck(socketRef.current, 'game:layoff', { targetMeldId, cardIds })
      }
      onSwapJoker={(targetMeldId, cardId) =>
        emitAck(socketRef.current, 'game:swapJoker', { targetMeldId, cardId })
      }
      onDiscard={(cardId) => emitAck(socketRef.current, 'game:discard', { cardId })}
      onNextRound={() => emitAck(socketRef.current, 'game:nextRound')}
      onPlayAgain={() => emitAck(socketRef.current, 'game:playAgain')}
      onLeaveRoom={handleLeaveRoom}
      onSendChat={(text) => emitAck(socketRef.current, 'room:chat', { text })}
    />
  );
};
