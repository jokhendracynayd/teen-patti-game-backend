import { Card, Seat } from './database';

export enum GamePhase {
  IDLE = 'idle',
  BETTING = 'betting',
  RESULT = 'result'
}

export interface GameState {
  gameId: string;
  phase: GamePhase;
  timeRemaining: number;  // Seconds
  bettingEndsAt: Date;
  resultEndsAt?: Date;
  pots: {
    A: number;
    B: number;
    C: number;
    total: number;
  };
  cards?: {
    A: Card[];
    B: Card[];
    C: Card[];
  };
  winner?: Seat;
  hands?: {
    A: HandEvaluation;
    B: HandEvaluation;
    C: HandEvaluation;
  };
  connectedUsers: number;
}

export enum HandRank {
  TRAIL = 1,           // Three of a kind
  PURE_SEQUENCE = 2,   // Straight flush
  SEQUENCE = 3,        // Straight
  COLOR = 4,           // Flush
  PAIR = 5,            // Pair
  HIGH_CARD = 6        // High card
}

export interface HandEvaluation {
  rank: HandRank;
  score: number;
  handName: string;
  cards: Card[];
}

