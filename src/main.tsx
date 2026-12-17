import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import type { View } from "../server/index";
import type { Card, Seat, Suit } from "./engine";
import "./style.css";

const socket = io();
const SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
const rankName = (r: number) => ({ 11: "J", 12: "Q", 13: "K", 14: "A" })[r] ?? String(r);
const teamLabel = (s: number) => (s % 2 === 0 ? "Team A" : "Team B");

// sessionStorage keeps your seat after a page refresh, separately for each tab.
const saved = () => JSON.parse(sessionStorage.getItem("seat") ?? "null");

function CardFace({ card, onClick, disabled }: { card: Card; onClick?: () => void; disabled?: boolean }) {
  const red = card.suit === "H" || card.suit === "D";
  return (
    <button className={`card ${red ? "red" : ""}`} onClick={onClick} disabled={disabled || !onClick}
      aria-label={`${rankName(card.rank)} ${SYMBOL[card.suit]}`}>
      <b>{rankName(card.rank)}</b>
      <span>{SYMBOL[card.suit]}</span>
    </button>
  );
}

function App() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState(new URLSearchParams(location.search).get("room") ?? "");

  const send = (event: string, data: object = {}) =>
    socket.emit(event, data, (res: { error?: string; code?: string; token?: string }) => {
      setError(res.error ?? "");
      if (res.token) sessionStorage.setItem("seat", JSON.stringify(res));
    });

  useEffect(() => {
    socket.on("view", setView);
    const rejoin = () =>
      saved() &&
      socket.emit("rejoin", saved(), (res: { error?: string }) => {
        if (res.error) {
          sessionStorage.removeItem("seat");
          setView(null);
        }
      });
    socket.on("connect", rejoin);
    if (socket.connected) rejoin();
    return () => {
      socket.off("view", setView);
      socket.off("connect", rejoin);
    };
  }, []);

  if (!view)
    return (
      <main className="lobby">
        <h1>Sar 2 v 2</h1>
        <input placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
        <button onClick={() => send("create", { name })}>Create a room</button>
        <input placeholder="Room code" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <button onClick={() => send("join", { code, name })}>Join room</button>
        <p className="error">{error}</p>
      </main>
    );

  const g = view.game;
  const nameOf = (s: number) => view.players[s]?.name ?? "Empty";

  if (!g)
    return (
      <main className="lobby">
        <h1>Room {view.code}</h1>
        <p>Share this link: {location.origin}/?room={view.code}</p>
        {[0, 1, 2, 3].map((s) => (
          <div className="row" key={s}>
            <span>{teamLabel(s)}: {nameOf(s)}{s === view.you && " (you)"}</span>
            {!view.players[s] && <button onClick={() => send("move", { to: s })}>Sit here</button>}
          </div>
        ))}
        <button disabled={view.players.some((p) => !p)} onClick={() => send("start")}>Start game</button>
        <p className="error">{error}</p>
      </main>
    );

  // Draw the table so that you are always at the bottom and play goes clockwise.
  const places = ["bottom", "left", "top", "right"];
  const placeOf = (s: number) => places[(s - view.you + 4) % 4];
  const shown = g.trick.length ? g.trick : g.lastTrick?.plays ?? [];
  const myBid = g.phase === "bidding" && g.turn === view.you;
  const mustBid = g.bids.every((b) => b === null);

  const hand = (cards: Card[], seat: Seat) => (
    <div className="hand">
      {cards.map((c) => {
        const active = g.playFrom === seat;
        const legal = g.legal.some((l) => l.suit === c.suit && l.rank === c.rank);
        return <CardFace key={c.suit + c.rank} card={c} disabled={active && !legal}
          onClick={active ? () => send("play", { card: c }) : undefined} />;
      })}
    </div>
  );

  return (
    <main>
      <header>
        <span>Team A: <b>{g.scores[0]}</b></span>
        <span>Team B: <b>{g.scores[1]}</b></span>
        <span>Trump: <b>{g.trump ? SYMBOL[g.trump] : "-"}</b></span>
        <span>Bid: <b>{g.bid ? `${g.bid} (${nameOf(g.bidder)})` : "-"}</b></span>
        <span>Tricks A {g.tricks[0]}, B {g.tricks[1]}</span>
        <span>Room {view.code}</span>
      </header>

      <section className="table">
        {[0, 1, 2, 3].map((s) => (
          <div key={s} className={`seat ${placeOf(s)} ${g.turn === s && !g.phase.endsWith("Over") ? "turn" : ""}`}>
            <b>{nameOf(s)}</b>
            <small>
              {teamLabel(s)}, {g.counts[s]} cards{g.dealer === s && ", dealer"}
              {g.phase === "bidding" && g.bids[s] !== null && `, ${g.bids[s]}`}
              {view.players[s] && !view.players[s]!.online && ", offline"}
            </small>
          </div>
        ))}
        {shown.map((p) => (
          <div key={p.seat} className={`played ${placeOf(p.seat)} ${g.trick.length ? "" : "old"}`}>
            <CardFace card={p.card} />
          </div>
        ))}
      </section>

      <p className="status" aria-live="polite">
        {g.message}
        {g.lastTrick && !g.trick.length && ` ${nameOf(g.lastTrick.winner)} won the last trick.`}
      </p>
      <p className="error">{error}</p>

      {myBid && (
        <div className="row">
          {[7, 8, 9, 10, 11].filter((n) => n > g.bid).map((n) => (
            <button key={n} onClick={() => send("bid", { value: n })}>Bid {n}</button>
          ))}
          {!mustBid && <button onClick={() => send("bid", { value: "pass" })}>Pass</button>}
        </div>
      )}
      {g.phase === "trump" && g.bidder === view.you && (
        <div className="row">
          Choose trump:
          {(Object.keys(SYMBOL) as Suit[]).map((s) => (
            <button key={s} onClick={() => send("trump", { suit: s })}>{SYMBOL[s]}</button>
          ))}
        </div>
      )}
      {g.phase === "roundOver" && <button onClick={() => send("next")}>Next round</button>}
      {g.phase === "matchOver" && <button onClick={() => send("start")}>Play a new match</button>}

      {g.openHand && g.openSeat !== view.you && (
        <>
          <h2>{nameOf(g.openSeat!)}'s open cards</h2>
          {hand(g.openHand, g.openSeat!)}
        </>
      )}
      <h2>Your cards{g.playFrom === view.you && ": your turn"}</h2>
      {hand(g.hand, view.you)}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
