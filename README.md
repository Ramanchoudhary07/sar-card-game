# Sar 2 v 2

## Run it on your computer
1. Install Node.js (version 20 or newer) from https://nodejs.org
2. In this folder, run:

       npm install
       npm run build
       npm start

3. Open http://localhost:3000. To try it alone, open 4 tabs: create a room in one, join with the code in the other three.

Friends on the same Wi-Fi can join at http://YOUR-COMPUTER-IP:3000

## Put it online
Upload the folder to GitHub and create a Node web service (for example on Render or Railway).
Build command: `npm install --include=dev && npm run build`. Start command: `npm start`.
Rooms live in memory, so a server restart ends running games.

## Where things are
- src/engine.ts: all the rules (change rules here)
- server/index.ts: rooms and what each player can see
- src/main.tsx, src/style.css: the screen and card design
- test/engine.test.ts: rule tests (`npm test`)
