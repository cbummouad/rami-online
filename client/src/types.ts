export type Suit = 'S' | 'H' | 'D' | 'C' | 'JOKER';

export interface Card {
  id: string;
  suit: Suit;
  rank: number; // 1..13 or 0 for Joker
  deck: number;
  isJoker: boolean;
  representedSuit?: Suit;
  representedRank?: number;
  effectiveRank?: number;
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  gamesPlayed: number;
  gamesWon: number;
  roundsWon: number;
  ramiSecs: number;
  totalPenaltyPoints: number;
  createdAt: string;
}

export interface GameSettings {
  minOpenPoints: number;
  requireCleanRun: boolean;
  jokerPenalty: number;
  targetScore: number;
  discardRule: 'must_meld' | 'free';
  handSize: number;
}

export interface RoomMember {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
}

export interface TableMeld {
  id: string;
  ownerId: string;
  type: 'set' | 'run';
  suit: Suit | null;
  rank: number | null;
  startRank: number | null;
  endRank: number | null;
  points: number;
  isClean: boolean;
  orderedCards: Card[];
}

export interface MatchPlayer {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  isBot: boolean;
  seatIndex: number;
  totalScore: number;
  eliminated: boolean;
  ramiSecCount: number;
  roundsWon: number;
  hasOpened: boolean;
  handCount: number;
  hand?: Card[];
}

export interface RoundBreakdown {
  playerId: string;
  displayName: string;
  roundPoints: number;
  basePoints?: number;
  totalScore: number;
  eliminated: boolean;
  isWinner: boolean;
  remainingCards?: Card[];
}

export interface RoundSummary {
  roundNumber: number;
  winnerId: string;
  winnerName: string;
  isRamiSec: boolean;
  multiplier: number;
  breakdown: RoundBreakdown[];
}

export interface MatchState {
  settings: GameSettings;
  roundNumber: number;
  status: 'IN_PROGRESS' | 'ROUND_OVER' | 'MATCH_OVER';
  turnPhase: 'DRAW' | 'PLAY';
  currentPlayerId: string | null;
  pickedDiscardCardId: string | null;
  pickedDiscardIsFree?: boolean;
  actedThisTurn: boolean;
  stockCount: number;
  discardTop: Card | null;
  discardCount: number;
  firstDiscardAvailable?: boolean;
  firstDiscardCard?: Card | null;
  tableMelds: TableMeld[];
  lastAction: {
    type: string;
    playerId?: string;
    message: string;
    isRamiSec?: boolean;
  } | null;
  roundHistory: RoundSummary[];
  winnerId: string | null;
  players: MatchPlayer[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  avatarColor: string;
  text: string;
  timestamp: string;
}

export interface RoomState {
  code: string;
  hostId: string;
  isPublic: boolean;
  settings: GameSettings;
  inGame: boolean;
  members: RoomMember[];
  chat: ChatMessage[];
  match: MatchState | null;
}

export interface PublicRoomSummary {
  code: string;
  hostName: string;
  playerCount: number;
  settings: GameSettings;
}

export interface MatchHistoryItem {
  id: string;
  roomCode: string;
  winnerUserId: string | null;
  winnerName: string;
  roundsCount: number;
  settings: GameSettings;
  createdAt: string;
  players: {
    userId: string | null;
    displayName: string;
    isBot: boolean;
    finalScore: number;
    roundsWon: number;
    ramiSecCount: number;
    isWinner: boolean;
  }[];
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  gamesPlayed: number;
  gamesWon: number;
  roundsWon: number;
  ramiSecs: number;
  totalPenaltyPoints: number;
}
