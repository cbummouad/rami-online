# Rami Online — Moroccan Rummy Multiplayer

Play **Moroccan Rami** online with friends in real time, complete with user accounts, profiles, match history, leaderboard, and optional AI bots.

## Features

- **Moroccan Rami Rules (108 Cards):** Two 52-card decks + 4 Jokers, 14-card deal, Sets & Runs (low Ace `A-2-3` = 1 pt, high Ace `Q-K-A` = 11 pts), **51-pt opening with clean run** (configurable to 71 pts or 0 pts), **Joker Swaps**, **Laying Off**, and **Rami Sec (×2 penalty)** when opening and emptying your hand in one turn.
- **Multiplayer Rooms & Invite Links:** Create a private or public 2–4 player room, share the 6-character code or `?room=CODE` invite link, chat at the table, and add AI bots when you need extra players.
- **Accounts, Profiles & Match History:** Persistent SQLite database (`node:sqlite`) tracking wins, rounds won, Rami Secs, personal match history, and a global leaderboard.

## Running Locally

```bash
# Install dependencies (first time)
npm install
npm --prefix server install
npm --prefix client install

# Development (Vite dev server on :5173 + Node server on :3001)
npm run dev

# Production build + single-port server on :3001
npm run build
npm start
```

## Deploying on Railway (Recommended)

This repo includes [Dockerfile](file:///d:/rami/Dockerfile) and [railway.json](file:///d:/rami/railway.json) preconfigured for Railway:

1. Push `d:\rami` to a GitHub repository (or deploy directly with the Railway CLI: `railway up`).
2. Create a **New Project → Deploy from GitHub Repo** in Railway. Railway will automatically build with `Dockerfile` (Node 24 + Vite production bundle) and run `/api/health` checks.
3. **Persist Accounts & Match History:** In your Railway service, go to **+ New → Volume**, mount it at `/data` (Railway automatically sets `RAILWAY_VOLUME_MOUNT_PATH=/data`, which the server uses to store `rami.db`).
4. Under **Settings → Networking**, click **Generate Domain** to get your `https://....up.railway.app` URL and share it with your friends!

## Playing With Friends Online

- **Via Railway:** Share your Railway URL or room invite link (`https://<your-app>.up.railway.app?room=CODE`).
- **Same Wi-Fi / LAN:** Start with `npm start` and share `http://<your-local-ip>:3001`.

## Running Tests

```bash
npm test
```
