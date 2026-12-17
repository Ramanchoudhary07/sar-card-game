import { test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import * as E from "../src/engine";

const start = () => E.newGame(randomInt);
const card = (suit: E.Suit, rank: number) => ({ suit, rank });

function bidAll(g: E.Game, first: number) {
  E.placeBid(g, g.turn, first);
  if (first < 11) for (let i = 0; i < 3; i++) E.placeBid(g, g.turn, "pass");
  E.chooseTrump(g, g.bidder, "S");
}

test("deals 52 different cards", () => {
  const g = start();
  assert.equal(new Set(g.hands.flat().map((c) => c.suit + c.rank)).size, 52);
});

test("first player must bid and later bids must be higher", () => {
  const g = start();
  assert.throws(() => E.placeBid(g, g.turn, "pass"));
  E.placeBid(g, g.turn, 8);
  assert.throws(() => E.placeBid(g, g.turn, 8));
});

test("trick winner: trump beats suit led, off-suit card is wasted", () => {
  const trick = (cards: E.Card[]) => cards.map((c, i) => ({ seat: i as E.Seat, card: c }));
  assert.equal(E.trickWinner(trick([card("H", 10), card("D", 14), card("H", 12), card("H", 2)]), "S"), 2);
  assert.equal(E.trickWinner(trick([card("H", 14), card("S", 2), card("S", 5), card("H", 13)]), "S"), 2);
});

test("points cancel: failing an 8 bid with 8 points leaves the other team 8", () => {
  const g = start();
  bidAll(g, 8);
  const bidTeam = E.teamOf(g.bidder);
  g.score = bidTeam === 0 ? 8 : -8;
  // Set up the deciding trick: the other side already has 5.
  g.tricks = bidTeam === 0 ? [0, 5] : [5, 0];
  const other = E.nextSeat(g.bidder);
  g.hands = [[], [], [], []];
  for (let s = 0; s < 4; s++) g.hands[s] = [card("H", s === other ? 14 : 2 + s)];
  for (let i = 0; i < 4; i++) E.playCard(g, E.controllerOf(g, g.turn), g.hands[g.turn][0]);
  assert.equal(g.phase, "roundOver");
  assert.equal(E.scoreOf(g, bidTeam), 0);
  assert.equal(E.scoreOf(g, (1 - bidTeam) as E.Team), 8);
});

test("on 11 the bidder plays the partner's hand", () => {
  const g = start();
  bidAll(g, 11);
  assert.equal(E.controllerOf(g, E.partnerOf(g.bidder)), g.bidder);
});

test("500 random full matches always finish correctly", () => {
  for (let m = 0; m < 500; m++) {
    const g = start();
    for (let step = 0; g.phase !== "matchOver"; step++) {
      assert.ok(step < 200_000, "match did not finish");
      if (g.phase === "bidding") {
        const can = [7, 8, 9, 10, 11].filter((n) => n > g.bid);
        const first = g.bids.every((b) => b === null);
        E.placeBid(g, g.turn, first || randomInt(3) === 0 ? can[0] : "pass");
      } else if (g.phase === "trump") E.chooseTrump(g, g.bidder, E.SUITS[randomInt(4)]);
      else if (g.phase === "playing") {
        const legal = E.legalCards(g, g.turn);
        E.playCard(g, E.controllerOf(g, g.turn), legal[randomInt(legal.length)]);
      } else E.nextRound(g, randomInt);
    }
    assert.ok(Math.abs(g.score) >= E.TARGET_SCORE);
  }
});
