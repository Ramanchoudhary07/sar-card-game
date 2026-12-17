// All game rules live here. No networking or UI, so it is easy to test and change.
export type Suit = "S" | "H" | "D" | "C";
export type Card = { suit: Suit; rank: number }; // rank 2..14, 14 = Ace
export type Seat = 0 | 1 | 2 | 3; // clockwise; seats 0+2 are Team A, 1+3 are Team B
export type Team = 0 | 1;
export type Phase = "bidding" | "trump" | "playing" | "roundOver" | "matchOver";

export const TARGET_SCORE = 52;
export const SUITS: Suit[] = ["S", "H", "D", "C"];

export type Game = {
  phase: Phase;
  dealer: Seat;
  lastDealer: [Seat | null, Seat | null]; // per team, so partners take turns
  turn: Seat; // the hand that must act
  hands: Card[][];
  bids: (number | "pass" | null)[];
  bid: number;
  bidder: Seat;
  trump: Suit | null;
  trick: { seat: Seat; card: Card }[];
  lastTrick: { plays: { seat: Seat; card: Card }[]; winner: Seat } | null;
  tricks: [number, number];
  score: number; // positive: Team A holds the points, negative: Team B
  message: string;
};

export const teamOf = (s: Seat): Team => (s % 2) as Team;
export const nextSeat = (s: Seat): Seat => ((s + 1) % 4) as Seat;
export const partnerOf = (s: Seat): Seat => ((s + 2) % 4) as Seat;
export const teamName = (t: Team) => (t === 0 ? "Team A" : "Team B");
export const scoreOf = (g: { score: number }, t: Team) => Math.max(0, t === 0 ? g.score : -g.score);

export function shuffledDeck(random: (n: number) => number): Card[] {
  const deck = SUITS.flatMap((suit) => Array.from({ length: 13 }, (_, i) => ({ suit, rank: i + 2 })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function deal(g: Game, deck: Card[]) {
  g.hands = [0, 1, 2, 3].map((i) =>
    deck.slice(i * 13, i * 13 + 13).sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || b.rank - a.rank),
  );
  g.lastDealer[teamOf(g.dealer)] = g.dealer;
  g.phase = "bidding";
  g.turn = nextSeat(g.dealer);
  g.bids = [null, null, null, null];
  g.bid = 0;
  g.bidder = g.turn;
  g.trump = null;
  g.trick = [];
  g.lastTrick = null;
  g.tricks = [0, 0];
  g.message = "Cards are dealt. Bidding starts.";
}

export function newGame(random: (n: number) => number): Game {
  const g = { dealer: random(4) as Seat, lastDealer: [null, null], score: 0 } as unknown as Game;
  deal(g, shuffledDeck(random));
  return g;
}

/** The person who controls a hand. On an 11 bid the bidder also plays the partner's hand. */
export function controllerOf(g: Game, hand: Seat): Seat {
  return g.phase === "playing" && g.bid === 11 && hand === partnerOf(g.bidder) ? g.bidder : hand;
}

export function placeBid(g: Game, seat: Seat, value: number | "pass") {
  if (g.phase !== "bidding" || seat !== g.turn) throw new Error("It is not your turn to bid");
  const first = g.bids.every((b) => b === null);
  if (value === "pass") {
    if (first) throw new Error("The first player must bid");
  } else {
    if (!Number.isInteger(value) || value < 7 || value > 11) throw new Error("Bid must be 7 to 11");
    if (value <= g.bid) throw new Error("Bid must be higher than the current bid");
    g.bid = value;
    g.bidder = seat;
  }
  g.bids[seat] = value;
  // Everyone gets one chance. Nobody can beat 11, so it ends the bidding.
  if (g.bid === 11 || g.bids.every((b) => b !== null)) {
    g.phase = "trump";
    g.turn = g.bidder;
  } else {
    g.turn = nextSeat(seat);
  }
}

export function chooseTrump(g: Game, seat: Seat, suit: Suit) {
  if (g.phase !== "trump" || seat !== g.bidder) throw new Error("Only the highest bidder chooses the trump");
  if (!SUITS.includes(suit)) throw new Error("Unknown suit");
  g.trump = suit;
  g.phase = "playing";
  g.turn = g.bidder;
  g.message = "The bidder leads the first trick.";
}

export function legalCards(g: Game, hand: Seat): Card[] {
  const cards = g.hands[hand];
  if (g.trick.length === 0) return cards;
  const following = cards.filter((c) => c.suit === g.trick[0].card.suit);
  return following.length ? following : cards;
}

export function trickWinner(trick: { seat: Seat; card: Card }[], trump: Suit): Seat {
  return trick.reduce((best, p) => {
    const beats =
      p.card.suit === best.card.suit ? p.card.rank > best.card.rank : p.card.suit === trump;
    return beats ? p : best;
  }).seat;
}

export function playCard(g: Game, player: Seat, card: Card) {
  if (g.phase !== "playing" || controllerOf(g, g.turn) !== player) throw new Error("It is not your turn");
  const hand = g.turn;
  const same = (c: Card) => c.suit === card.suit && c.rank === card.rank;
  if (!g.hands[hand].some(same)) throw new Error("That card is not in this hand");
  if (!legalCards(g, hand).some(same)) throw new Error("You must follow the suit");

  g.hands[hand] = g.hands[hand].filter((c) => !same(c));
  g.trick.push({ seat: hand, card: { suit: card.suit, rank: card.rank } });
  if (g.trick.length < 4) {
    g.turn = nextSeat(hand);
    return;
  }

  const winner = trickWinner(g.trick, g.trump!);
  g.tricks[teamOf(winner)]++;
  g.lastTrick = { plays: g.trick, winner };
  g.trick = [];
  g.turn = winner;

  const bidTeam = teamOf(g.bidder);
  const otherTeam = (1 - bidTeam) as Team;
  if (g.tricks[bidTeam] >= g.bid) finishRound(g, bidTeam, g.bid, "made the bid");
  else if (g.tricks[otherTeam] > 13 - g.bid) finishRound(g, otherTeam, g.bid * 2, "stopped the bid");
}

function finishRound(g: Game, team: Team, points: number, what: string) {
  // One signed number: points won first cancel the other team's points.
  g.score += team === 0 ? points : -points;
  g.phase = Math.abs(g.score) >= TARGET_SCORE ? "matchOver" : "roundOver";
  g.message = `${teamName(team)} ${what} (${points} points).`;
  if (g.phase === "matchOver") g.message += ` ${teamName(team)} wins the match!`;
}

export function nextRound(g: Game, random: (n: number) => number) {
  if (g.phase !== "roundOver") throw new Error("The round is not over");
  // The team on 0 points deals. If both are on 0, the same dealer deals again.
  if (g.score !== 0) {
    const team: Team = g.score > 0 ? 1 : 0;
    const last = g.lastDealer[team];
    g.dealer = last === null ? ((team + 2 * random(2)) as Seat) : partnerOf(last);
  }
  deal(g, shuffledDeck(random));
}
