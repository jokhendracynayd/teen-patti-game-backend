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

