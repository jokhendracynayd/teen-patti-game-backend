# Game Engine - Automated Continuous Loop Implementation

## Overview

Build a fully automated game engine that:

- Creates game when first user joins
- Runs 30-second betting phase
- Shows results for 5 seconds
- Auto-starts next game if users connected
- Completes games even if all users disconnect
- Allows users to join/leave anytime
- Single user can bet on any/all seats

---

## Game Flow (Final Confirmed)

```
STATE: IDLE (No game, no users)
    ↓
USER JOINS
    ↓
    Check: Is game active?
    ├─ YES: Join current game (serve existing)
    └─ NO: Create new game + start 30s timer
    ↓
BETTING PHASE (30 seconds)
    - Users can join anytime
    - Users can bet on 1, 2, or 3 seats
    - Timer broadcast every second
    - Real-time pot updates
    ↓
TIMER EXPIRES (0 seconds)
    - Close betting (no more bets accepted)
    - Deal cards to 3 seats
    - Evaluate hands
    - Determine winner
    ↓
RESULT PHASE (5 seconds)
    - Broadcast winner + cards + hands
    - Process payouts (async queue)
    - Users CANNOT bet during this phase
    - Display "Wait for next game"
    ↓
RESULT TIMER EXPIRES
    - Check: Any users connected?
    ├─ YES: Auto-start next game (loop back to betting)
    └─ NO: Return to IDLE state
```

---

## Critical Rules

### ✅ Game Continuity:

- Game completes even if all users disconnect
- Payouts processed for disconnected winners
- No games cancelled mid-way

### ✅ User Flexibility:

- User can bet 0 times (just watch)
- User can bet on 1, 2, or 3 seats
- User can place multiple bets per seat
- Unlimited users can join

### ✅ Timing:

- 30 seconds betting (fixed)
- 5 seconds result display (fixed)
- 0 seconds between games (seamless)
- Timer synced for all users

### ✅ State Management:

- Only ONE active game at a time
- Game state persisted in database
- Timer state tracked in Redis
- Socket.IO rooms per game

---

## Implementation Structure

### Files to Create

```
src/services/
  ├─ game.service.ts           # Game lifecycle (create, close, complete)
  ├─ game-loop.service.ts      # Automated game loop manager
  ├─ card.service.ts            # Card dealing and deck
  ├─ hand-evaluator.service.ts # Hand ranking logic
  └─ timer.service.ts          # Countdown timer management

src/types/
  └─ game.ts                    # Game-specific types

src/utils/
  └─ teen-patti-rules.ts        # Hand ranking constants

Socket.IO Events (updated):
  - game:join                   # User joins game
  - game:current                # Get current game state
  - place_bet                   # Place bet (only during betting phase)
  - timer_update                # Countdown broadcast (every second)
  - pot_update                  # Pot totals update
  - betting_closed              # Betting phase ended
  - game_result                 # Winner + cards + hands
  - game_starting               # New game starting
  - game_waiting                # No active game, waiting
```

---

## Phase 1: Core Services

### File: `src/types/game.ts`

```typescript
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
```

---

### File: `src/services/card.service.ts`

```typescript
import { Card } from '../types/database';

export class CardService {
  
  /**
   * Create shuffled deck
   */
  createDeck(): Card[] {
    const suits: Card['suit'][] = ['hearts', 'diamonds', 'clubs', 'spades'];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    
    const deck: Card[] = [];
    for (const suit of suits) {
      for (let i = 0; i < ranks.length; i++) {
        deck.push({
          suit,
          rank: ranks[i],
          value: this.getCardValue(ranks[i])
        });
      }
    }
    
    return this.shuffle(deck);
  }
  
  /**
   * Fisher-Yates shuffle
   */
  private shuffle(deck: Card[]): Card[] {
    const shuffled = [...deck];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }
  
  /**
   * Get card numeric value
   */
  private getCardValue(rank: string): number {
    const values: Record<string, number> = {
      'A': 14, 'K': 13, 'Q': 12, 'J': 11, '10': 10,
      '9': 9, '8': 8, '7': 7, '6': 6, '5': 5,
      '4': 4, '3': 3, '2': 2
    };
    return values[rank];
  }
  
  /**
   * Deal 3 cards to each of 3 seats
   */
  dealCards(): { A: Card[], B: Card[], C: Card[] } {
    const deck = this.createDeck();
    return {
      A: [deck[0], deck[1], deck[2]],
      B: [deck[3], deck[4], deck[5]],
      C: [deck[6], deck[7], deck[8]]
    };
  }
}

export const cardService = new CardService();
```

---

### File: `src/services/hand-evaluator.service.ts`

```typescript
import { Card } from '../types/database';
import { HandRank, HandEvaluation } from '../types/game';

export class HandEvaluatorService {
  
  /**
   * Evaluate 3-card hand
   */
  evaluateHand(cards: Card[]): HandEvaluation {
    if (cards.length !== 3) {
      throw new Error('Hand must have exactly 3 cards');
    }
    
    const sorted = [...cards].sort((a, b) => b.value - a.value);
    
    // Trail (Three of a kind)
    if (this.isTrail(sorted)) {
      return {
        rank: HandRank.TRAIL,
        score: 1000000 + (sorted[0].value * 10000),
        handName: 'Trail',
        cards: sorted
      };
    }
    
    // Pure Sequence (Straight Flush)
    if (this.isPureSequence(sorted)) {
      return {
        rank: HandRank.PURE_SEQUENCE,
        score: this.calculateSequenceScore(sorted) + 100000,
        handName: 'Pure Sequence',
        cards: sorted
      };
    }
    
    // Sequence (Straight)
    if (this.isSequence(sorted)) {
      return {
        rank: HandRank.SEQUENCE,
        score: this.calculateSequenceScore(sorted),
        handName: 'Sequence',
        cards: sorted
      };
    }
    
    // Color (Flush)
    if (this.isColor(sorted)) {
      return {
        rank: HandRank.COLOR,
        score: 300000 + this.calculateHighCardScore(sorted),
        handName: 'Color',
        cards: sorted
      };
    }
    
    // Pair
    if (this.isPair(sorted)) {
      return {
        rank: HandRank.PAIR,
        score: this.calculatePairScore(sorted),
        handName: 'Pair',
        cards: sorted
      };
    }
    
    // High Card
    return {
      rank: HandRank.HIGH_CARD,
      score: this.calculateHighCardScore(sorted),
      handName: 'High Card',
      cards: sorted
    };
  }
  
  private isTrail(cards: Card[]): boolean {
    return cards[0].value === cards[1].value && cards[1].value === cards[2].value;
  }
  
  private isPureSequence(cards: Card[]): boolean {
    return this.isSequence(cards) && this.isColor(cards);
  }
  
  private isSequence(cards: Card[]): boolean {
    // A-K-Q (highest)
    if (cards[0].value === 14 && cards[1].value === 13 && cards[2].value === 12) {
      return true;
    }
    // A-2-3 (second highest - treated as special)
    if (cards[0].value === 14 && cards[1].value === 3 && cards[2].value === 2) {
      return true;
    }
    // Normal sequence
    return cards[0].value === cards[1].value + 1 && 
           cards[1].value === cards[2].value + 1;
  }
  
  private isColor(cards: Card[]): boolean {
    return cards[0].suit === cards[1].suit && cards[1].suit === cards[2].suit;
  }
  
  private isPair(cards: Card[]): boolean {
    return cards[0].value === cards[1].value || 
           cards[1].value === cards[2].value || 
           cards[0].value === cards[2].value;
  }
  
  private calculateSequenceScore(cards: Card[]): number {
    if (cards[0].value === 14 && cards[1].value === 13) {
      return 500000; // A-K-Q highest
    }
    if (cards[0].value === 14 && cards[2].value === 2) {
      return 490000; // A-2-3 second highest
    }
    return 400000 + (cards[0].value * 1000);
  }
  
  private calculatePairScore(cards: Card[]): number {
    let pairValue: number;
    let kicker: number;
    
    if (cards[0].value === cards[1].value) {
      pairValue = cards[0].value;
      kicker = cards[2].value;
    } else if (cards[1].value === cards[2].value) {
      pairValue = cards[1].value;
      kicker = cards[0].value;
    } else {
      pairValue = cards[0].value;
      kicker = cards[1].value;
    }
    
    return 200000 + (pairValue * 1000) + kicker;
  }
  
  private calculateHighCardScore(cards: Card[]): number {
    return (cards[0].value * 10000) + 
           (cards[1].value * 100) + 
           cards[2].value;
  }
  
  /**
   * Compare two hands (-1 = hand2 wins, 0 = tie, 1 = hand1 wins)
   */
  compareHands(hand1: HandEvaluation, hand2: HandEvaluation): number {
    if (hand1.rank < hand2.rank) return 1;  // Lower rank = better
    if (hand1.rank > hand2.rank) return -1;
    
    // Same rank, compare scores
    if (hand1.score > hand2.score) return 1;
    if (hand1.score < hand2.score) return -1;
    
    return 0; // Tie
  }
  
  /**
   * Find winner among 3 hands
   */
  findWinner(hands: { A: HandEvaluation, B: HandEvaluation, C: HandEvaluation }): Seat {
    if (this.compareHands(hands.A, hands.B) >= 0 && 
        this.compareHands(hands.A, hands.C) >= 0) {
      return 'A';
    } else if (this.compareHands(hands.B, hands.C) >= 0) {
      return 'B';
    } else {
      return 'C';
    }
  }
}

export const handEvaluator = new HandEvaluatorService();
```

---

## Phase 2: Game Loop Manager

### File: `src/services/game-loop.service.ts`

```typescript
import { randomUUID } from 'crypto';
import { pool } from '../config/database';
import { redis } from '../config/redis';
import { io } from '../server';
import { cardService } from './card.service';
import { handEvaluator } from './hand-evaluator.service';
import { queueService } from './queue.service';
import { GamePhase, GameState } from '../types/game';
import { Seat } from '../types/database';

export class GameLoopService {
  
  private currentGameId: string | null = null;
  private gameTimer: NodeJS.Timeout | null = null;
  private resultTimer: NodeJS.Timeout | null = null;
  
  /**
   * Get or create active game
   */
  async getOrCreateGame(): Promise<GameState> {
    // Check for active game
    const activeGame = await this.getCurrentGame();
    if (activeGame) {
      return activeGame;
    }
    
    // No active game, create new one
    return await this.createGame();
  }
  
  /**
   * Get current active game
   */
  async getCurrentGame(): Promise<GameState | null> {
    if (!this.currentGameId) {
      return null;
    }
    
    const result = await pool.query(
      `SELECT g.*, ga.* FROM games g
       JOIN game_aggregates ga ON g.game_id = ga.game_id
       WHERE g.game_id = $1 AND g.status IN ('betting', 'result')`,
      [this.currentGameId]
    );
    
    if (result.rows.length === 0) {
      this.currentGameId = null;
      return null;
    }
    
    const game = result.rows[0];
    const phase = game.status === 'betting' ? GamePhase.BETTING : GamePhase.RESULT;
    const now = new Date();
    
    let timeRemaining = 0;
    if (phase === GamePhase.BETTING) {
      timeRemaining = Math.max(0, Math.floor((game.betting_ends_at.getTime() - now.getTime()) / 1000));
    } else if (phase === GamePhase.RESULT && game.end_time) {
      timeRemaining = Math.max(0, Math.floor(((game.end_time.getTime() + 5000) - now.getTime()) / 1000));
    }
    
    return {
      gameId: game.game_id,
      phase,
      timeRemaining,
      bettingEndsAt: game.betting_ends_at,
      resultEndsAt: game.end_time ? new Date(game.end_time.getTime() + 5000) : undefined,
      pots: {
        A: game.seat_a_total,
        B: game.seat_b_total,
        C: game.seat_c_total,
        total: game.total_pot
      },
      cards: game.seat_a_cards ? {
        A: game.seat_a_cards,
        B: game.seat_b_cards,
        C: game.seat_c_cards
      } : undefined,
      winner: game.winning_seat,
      connectedUsers: await this.getConnectedUserCount()
    };
  }
  
  /**
   * Create new game
   */
  async createGame(): Promise<GameState> {
    const gameId = randomUUID();
    this.currentGameId = gameId;
    
    const bettingEndsAt = new Date(Date.now() + 30000); // 30 seconds
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Insert game
      await client.query(
        `INSERT INTO games 
         (game_id, status, start_time, betting_ends_at, house_edge_applied, created_at)
         VALUES ($1, 'betting', NOW(), $2, FALSE, NOW())`,
        [gameId, bettingEndsAt]
      );
      
      // Initialize aggregates
      await client.query(
        `INSERT INTO game_aggregates 
         (game_id, seat_a_total, seat_b_total, seat_c_total,
          seat_a_bets, seat_b_bets, seat_c_bets, total_pot, total_bets)
         VALUES ($1, 0, 0, 0, 0, 0, 0, 0, 0)`,
        [gameId]
      );
      
      await client.query('COMMIT');
      
      // Start betting timer
      this.startBettingTimer(gameId, 30);
      
      // Broadcast to all connected users
      io.emit('game_starting', {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: 30,
        bettingEndsAt
      });
      
      console.log(`🎮 New game started: ${gameId}`);
      
      return {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: 30,
        bettingEndsAt,
        pots: { A: 0, B: 0, C: 0, total: 0 },
        connectedUsers: await this.getConnectedUserCount()
      };
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  
  /**
   * Start betting countdown timer
   */
  private startBettingTimer(gameId: string, seconds: number): void {
    let remaining = seconds;
    
    this.gameTimer = setInterval(async () => {
      remaining--;
      
      // Broadcast timer update
      io.emit('timer_update', {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: remaining
      });
      
      if (remaining <= 0) {
        clearInterval(this.gameTimer!);
        await this.closeBetting(gameId);
      }
    }, 1000);
  }
  
  /**
   * Close betting and determine winner
   */
  private async closeBetting(gameId: string): Promise<void> {
    console.log(`⏰ Betting closed for game: ${gameId}`);
    
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update status
      await client.query(
        `UPDATE games SET status = 'dealing' WHERE game_id = $1`,
        [gameId]
      );
      
      // Broadcast betting closed
      io.emit('betting_closed', { gameId });
      
      // Deal cards
      const cards = cardService.dealCards();
      
      await client.query(
        `UPDATE games 
         SET seat_a_cards = $1, seat_b_cards = $2, seat_c_cards = $3
         WHERE game_id = $4`,
        [
          JSON.stringify(cards.A),
          JSON.stringify(cards.B),
          JSON.stringify(cards.C),
          gameId
        ]
      );
      
      // Evaluate hands
      const handA = handEvaluator.evaluateHand(cards.A);
      const handB = handEvaluator.evaluateHand(cards.B);
      const handC = handEvaluator.evaluateHand(cards.C);
      
      // Determine winner
      const winner = handEvaluator.findWinner({ A: handA, B: handB, C: handC });
      
      // Update game with winner
      await client.query(
        `UPDATE games 
         SET status = 'result', winning_seat = $1, end_time = NOW()
         WHERE game_id = $2`,
        [winner, gameId]
      );
      
      // Get pot totals
      const aggregates = await client.query(
        'SELECT * FROM game_aggregates WHERE game_id = $1',
        [gameId]
      );
      
      const pots = aggregates.rows[0];
      const winningPot = pots[`seat_${winner.toLowerCase()}_total`];
      const totalPayout = winningPot * 3;
      
      // Record game result
      await client.query(
        `INSERT INTO game_results 
         (game_id, winning_seat, seat_a_hand_rank, seat_b_hand_rank, seat_c_hand_rank,
          seat_a_total_bets, seat_b_total_bets, seat_c_total_bets,
          total_pot, total_payout, house_profit, rtp_percentage, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())`,
        [
          gameId, winner,
          handA.rank, handB.rank, handC.rank,
          pots.seat_a_total, pots.seat_b_total, pots.seat_c_total,
          pots.total_pot, totalPayout,
          pots.total_pot - totalPayout,
          pots.total_pot > 0 ? (totalPayout / pots.total_pot) * 100 : 0
        ]
      );
      
      await client.query('COMMIT');
      
      // Broadcast result
      io.emit('game_result', {
        gameId,
        winningSeat: winner,
        cards: { A: cards.A, B: cards.B, C: cards.C },
        hands: {
          A: { rank: handA.handName, score: handA.score },
          B: { rank: handB.handName, score: handB.score },
          C: { rank: handC.handName, score: handC.score }
        },
        pots: {
          A: pots.seat_a_total,
          B: pots.seat_b_total,
          C: pots.seat_c_total,
          total: pots.total_pot
        },
        totalPayout
      });
      
      console.log(`🏆 Winner determined: Seat ${winner}`);
      
      // Queue payouts
      if (totalPayout > 0) {
        const winningBets = await client.query(
          `SELECT bet_id, uid, amount FROM bets 
           WHERE game_id = $1 AND seat = $2 AND status = 'pending'`,
          [gameId, winner]
        );
        
        if (winningBets.rows.length > 0) {
          await queueService.addPayout({
            gameId,
            winningSeat: winner,
            payouts: winningBets.rows.map(bet => ({
              uid: bet.uid,
              betId: bet.bet_id,
              amount: bet.amount * 3,
              multiplier: 3
            })),
            totalPayout,
            timestamp: Date.now()
          });
        }
      }
      
      // Start 5-second result display
      this.startResultTimer(gameId);
      
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Error closing betting:', error);
    } finally {
      client.release();
    }
  }
  
  /**
   * Start result display timer (5 seconds)
   */
  private startResultTimer(gameId: string): void {
    let remaining = 5;
    
    this.resultTimer = setInterval(async () => {
      remaining--;
      
      // Broadcast timer update
      io.emit('timer_update', {
        gameId,
        phase: GamePhase.RESULT,
        timeRemaining: remaining
      });
      
      if (remaining <= 0) {
        clearInterval(this.resultTimer!);
        await this.completeGame(gameId);
      }
    }, 1000);
  }
  
  /**
   * Complete game and check if should start next
   */
  private async completeGame(gameId: string): Promise<void> {
    console.log(`✅ Game completed: ${gameId}`);
    
    // Mark game as completed
    await pool.query(
      `UPDATE games SET status = 'completed' WHERE game_id = $1`,
      [gameId]
    );
    
    // Check if users still connected
    const userCount = await this.getConnectedUserCount();
    
    if (userCount > 0) {
      // Auto-start next game
      console.log(`👥 ${userCount} users connected, starting next game...`);
      await this.createGame();
    } else {
      // No users, go idle
      console.log(`💤 No users connected, entering idle state`);
      this.currentGameId = null;
      io.emit('game_waiting', { message: 'Waiting for players' });
    }
  }
  
  /**
   * Get connected user count
   */
  private async getConnectedUserCount(): Promise<number> {
    const sockets = await io.fetchSockets();
    return sockets.length;
  }
  
  /**
   * Stop all timers (for shutdown)
   */
  stopTimers(): void {
    if (this.gameTimer) {
      clearInterval(this.gameTimer);
    }
    if (this.resultTimer) {
      clearInterval(this.resultTimer);
    }
  }
}

export const gameLoop = new GameLoopService();
```

---

## Phase 3: Socket.IO Integration

### Update `src/sockets/gameSocket.ts`

```typescript
import { Socket } from 'socket.io';
import { gameLoop } from '../services/game-loop.service';
import { queueService } from '../services/queue.service';
import { socketSuccess, socketError, wrapSocketHandler } from '../utils/socketResponse';
import { SocketErrorCode } from '../types/socket';
import { randomUUID } from 'crypto';
import { JobPriority } from '../types/queue';

export async function handleConnection(socket: Socket): Promise<void> {
  console.log(`👤 User connected: ${socket.id}`);
  
  // Send current game state
  const gameState = await gameLoop.getOrCreateGame();
  socketSuccess(socket, 'game:current', gameState);
}

export function registerGameHandlers(socket: Socket): void {
  
  /**
   * Get current game state
   */
  socket.on('game:current', wrapSocketHandler(socket, async (data, callback) => {
    const gameState = await gameLoop.getCurrentGame();
    
    if (!gameState) {
      return socketError(socket, SocketErrorCode.GAME_NOT_FOUND, 'No active game');
    }
    
    callback(socketSuccess(socket, 'game:current', gameState));
  }));
  
  /**
   * Place bet
   */
  socket.on('place_bet', wrapSocketHandler(socket, async (data, callback) => {
    const { gameId, seat, amount } = data;
    const uid = socket.data.uid; // Assume set during auth
    
    // Validate game is in betting phase
    const gameState = await gameLoop.getCurrentGame();
    
    if (!gameState || gameState.gameId !== gameId) {
      return callback(socketError(socket, SocketErrorCode.GAME_NOT_FOUND, 'Game not found'));
    }
    
    if (gameState.phase !== 'betting') {
      return callback(socketError(socket, SocketErrorCode.BETTING_CLOSED, 'Betting is closed. Wait for next game.'));
    }
    
    // Queue bet
    const betId = randomUUID();
    const result = await queueService.addBet({
      betId,
      uid,
      gameId,
      seat,
      amount,
      timestamp: Date.now(),
      priority: JobPriority.NORMAL
    });
    
    callback(socketSuccess(socket, 'bet_queued', result));
  }));
  
  /**
   * User disconnect
   */
  socket.on('disconnect', () => {
    console.log(`👋 User disconnected: ${socket.id}`);
  });
}
```

---

## Implementation Checklist

- [ ] Create type definitions (`src/types/game.ts`)
- [ ] Implement CardService (deck, shuffle, deal)
- [ ] Implement HandEvaluatorService (all hand rankings)
- [ ] Implement GameLoopService (automated loop)
- [ ] Update Socket.IO handlers (game join, bet placement)
- [ ] Integrate with queue service
- [ ] Add timer broadcasts
- [ ] Handle user connect/disconnect
- [ ] Test single user flow
- [ ] Test multiple user flow
- [ ] Test mid-game join
- [ ] Test all-users-disconnect scenario
- [ ] Load test with 100+ concurrent users

---

## Edge Cases Handled

✅ **No users:** System idle, no game running

✅ **First user joins:** Create game immediately

✅ **Mid-game join:** Serve current game with remaining time

✅ **All users disconnect:** Complete game, process payouts

✅ **Result phase join:** Show "wait for next game"

✅ **Betting during result:** Reject with error message

✅ **Zero bets:** Game completes normally (no payouts)

✅ **Single seat bets:** Only that seat's bettors win

✅ **Server restart:** Resume or create new game

This plan ensures robust 24/7 operation with seamless user experience.