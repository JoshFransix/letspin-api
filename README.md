# letspin-api

Backend for Let'spin, a multiplayer wheel game on Sepolia. Players pick a room size, place a bet and pick a character; once the room fills, Chainlink VRF picks the winner and the contract pays out 90% of the pot.

The contract is the source of truth. This service exists so the frontend doesn't have to scan the chain itself:

- **Indexer** reads contract events in block batches and stores rooms, players and per-wallet stats in Postgres. Each batch and its cursor commit in one transaction, and every handler is idempotent, so a crash mid-batch just replays it.
- **Live updates** over Socket.IO. Clients watch the lobby or a single room and get a fresh room snapshot whenever the indexer touches it.
- **House players** keep rooms moving when traffic is thin. If a human has been waiting in a room for `HOUSE_FILL_AFTER_SECONDS`, house wallets take the remaining seats. They never open a room on their own, they re-check the live room state before betting, and they're excluded from the leaderboard.

Contract: [`0x80b75957a030Ff3DCA54Cb2E974508dcBF166469`](https://sepolia.etherscan.io/address/0x80b75957a030Ff3DCA54Cb2E974508dcBF166469)

## API

All routes are under `/api/v1`.

| Route | |
| --- | --- |
| `GET /lobby` | One slot per room size with its open room, plus rooms currently spinning |
| `GET /rooms/recent?limit=20` | Settled rooms, newest first |
| `GET /rooms/:id` | A single room with its players and VRF request |
| `GET /players/:address` | Stats and recent games for a wallet |
| `GET /leaderboard?limit=20` | Top wallets by winnings |
| `GET /health` | Database status and indexer lag |
| `GET /house` | House wallet balances |

Socket.IO namespace `/live`:

- emit `lobby:watch` to receive every room update
- emit `room:watch` / `room:unwatch` with a room id for a single room
- listen for `room`, which carries the same shape as `GET /rooms/:id`

## House wallets

The house uses wallets derived from one mnemonic (`m/44'/60'/0'/0/n`). Wallet 0 is the treasury: fund it and it tops up the others every few minutes, sending each one enough for the rooms it can sit in plus gas, and sweeping back anything well above that. Wallet `n` only ever sits in rooms with more than `n + 1` seats, because a human always holds the first seat.

The treasury address is printed on startup. Around 0.2 Sepolia ETH covers all room sizes.

## Running locally

Needs Node 20.12+ and Postgres.

```bash
docker compose up -d        # Postgres on localhost:5433
cp .env.example .env        # set RPC_URL
npm install
npm run start:dev
```

Migrations run on startup.

```bash
npm test
npm run typecheck
```

## Deploying

`docker-compose.prod.yml` runs Postgres and the API, with the API bound to `127.0.0.1:3002` for a reverse proxy in front. It reads `.env` for everything, including `DB_PASSWORD` for the database container.
