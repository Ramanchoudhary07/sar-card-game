import express from "express";
import { createServer } from "node:http";
import { randomInt, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import * as E from "../src/engine";

type Player = { token: string; name: string; socket: string | null };
type Room = { code: string; seats: (Player | null)[]; game: E.Game | null; touched: number };

const rooms = new Map<string, Room>();
const app = express();
app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
const http = createServer(app);
const io = new Server(http);

/** What one player is allowed to see. Other players' cards are never sent. */
function viewFor(room: Room, seat: E.Seat) {
  const g = room.game;
  const base = {
    code: room.code,
    you: seat,
    players: room.seats.map((p) => p && { name: p.name, online: p.socket !== null }),
  };
  if (!g) return { ...base, game: null };
  const open = g.bid === 11 && g.phase !== "bidding" && g.phase !== "trump" ? E.partnerOf(g.bidder) : null;
  const { hands, lastDealer, ...pub } = g;
  const myTurn = g.phase === "playing" && E.controllerOf(g, g.turn) === seat;
  return {
    ...base,
    game: {
      ...pub,
      hand: hands[seat],
      counts: hands.map((h) => h.length),
      openSeat: open,
      openHand: open === null ? null : hands[open],
      playFrom: myTurn ? g.turn : null,
      legal: myTurn ? E.legalCards(g, g.turn) : [],
      scores: [E.scoreOf(g, 0), E.scoreOf(g, 1)],
    },
  };
}
export type View = ReturnType<typeof viewFor>;

function broadcast(room: Room) {
  room.touched = Date.now();
  room.seats.forEach((p, i) => p?.socket && io.to(p.socket).emit("view", viewFor(room, i as E.Seat)));
}

io.on("connection", (socket) => {
  let room: Room | undefined;
  let seat: E.Seat | undefined;

  // Every request gets an answer: {} on success, {error} if not allowed.
  const on = (event: string, handler: (data: any) => object | void) =>
    socket.on(event, (data: any, reply: unknown) => {
      let result: object;
      try {
        result = handler(data ?? {}) ?? {};
      } catch (e) {
        result = { error: (e as Error).message };
      }
      if (typeof reply === "function") reply(result);
    });

  const sit = (r: Room, s: E.Seat, player: Player) => {
    player.socket = socket.id;
    r.seats[s] = player;
    room = r;
    seat = s;
    broadcast(r);
    return { code: r.code, token: player.token };
  };
  const cleanName = (n: unknown) => String(n ?? "").trim().slice(0, 16) || "Player";
  const find = (code: unknown) => {
    const r = rooms.get(String(code ?? "").toUpperCase());
    if (!r) throw new Error("Room not found");
    return r;
  };
  const current = () => {
    if (!room || seat === undefined) throw new Error("Join a room first");
    return { room, seat };
  };
  const game = () => {
    const c = current();
    if (!c.room.game) throw new Error("The game has not started");
    return { ...c, game: c.room.game };
  };

  on("create", ({ name }) => {
    if (room) throw new Error("You are already in a room");
    let code: string;
    do code = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[randomInt(24)]).join("");
    while (rooms.has(code));
    const r: Room = { code, seats: [null, null, null, null], game: null, touched: Date.now() };
    rooms.set(code, r);
    return sit(r, 0, { token: randomUUID(), name: cleanName(name), socket: null });
  });

  on("join", ({ code, name }) => {
    if (room) throw new Error("You are already in a room");
    const r = find(code);
    const free = r.seats.indexOf(null);
    if (free < 0) throw new Error("Room is full");
    return sit(r, free as E.Seat, { token: randomUUID(), name: cleanName(name), socket: null });
  });

  on("rejoin", ({ code, token }) => {
    const r = find(code);
    const s = r.seats.findIndex((p) => p?.token === token);
    if (s < 0) throw new Error("Seat not found");
    return sit(r, s as E.Seat, r.seats[s]!);
  });

  // Before the game starts, a player can move to an empty seat to change team.
  on("move", ({ to }) => {
    const c = current();
    if (c.room.game) throw new Error("The game has already started");
    if (![0, 1, 2, 3].includes(to) || c.room.seats[to]) throw new Error("Seat is taken");
    c.room.seats[to] = c.room.seats[c.seat];
    c.room.seats[c.seat] = null;
    seat = to;
    broadcast(c.room);
  });

  on("start", () => {
    const { room } = current();
    if (room.game && room.game.phase !== "matchOver") throw new Error("A match is already running");
    if (room.seats.some((p) => !p)) throw new Error("Four players are needed");
    room.game = E.newGame(randomInt);
    broadcast(room);
  });

  on("bid", ({ value }) => {
    const c = game();
    E.placeBid(c.game, c.seat, value);
    broadcast(c.room);
  });
  on("trump", ({ suit }) => {
    const c = game();
    E.chooseTrump(c.game, c.seat, suit);
    broadcast(c.room);
  });
  on("play", ({ card }) => {
    const c = game();
    E.playCard(c.game, c.seat, card);
    broadcast(c.room);
  });
  on("next", () => {
    const c = game();
    E.nextRound(c.game, randomInt);
    broadcast(c.room);
  });

  socket.on("disconnect", () => {
    const player = room && seat !== undefined ? room.seats[seat] : null;
    if (player?.socket !== socket.id) return;
    player.socket = null;
    broadcast(room!);
  });
});

// Forget rooms that have been empty for 2 hours.
setInterval(() => {
  for (const r of rooms.values())
    if (r.seats.every((p) => !p?.socket) && Date.now() - r.touched > 2 * 3600_000) rooms.delete(r.code);
}, 600_000).unref();

const port = Number(process.env.PORT) || 3000;
http.listen(port, () => console.log(`Game running on http://localhost:${port}`));
