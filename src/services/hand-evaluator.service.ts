import { Card, Seat } from '../types/database';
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

