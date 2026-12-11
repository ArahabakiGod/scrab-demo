# Scrab (browser demo source)

I developed **Scrab** and used an AI assistant to prepare this browser demo of the game.

Scrab is a cozy mobile collecting game about a hermit crab that digs up beach treasures, cleans the finds, trades with visitors and decorates a home. It is written in TypeScript end to end.

**Live demo:** https://arahabakigod.github.io/demos/scrab/index.html

This repository is a trimmed copy of the game that is used to build that demo. Everything you see in it is fictional: every page load starts a fresh guest save, and nothing is stored on a server.

## How the game works

The idea worth looking at is the **server-authoritative dig replay**:

1. The server issues a *sortie* (a dig expedition) and charges the energy for it.
2. During the sortie the client plays on its own, because digging has to feel instant. Each action (hit, hint, clean a find, sift) is applied to a local copy of the save with functions from `shared/` and appended to an action journal.
3. When the crab goes home, the journal is sent to the server, which **replays it with the same shared code** and decides what is carried home. Finishing twice with the same id is idempotent.

For the replay to match, the game logic is deterministic: all randomness goes through a seeded RNG, all time goes through an injectable `Clock`, and dig sites are generated from a seed (layers, rock patches, finds, organic outlines). A client that sends a forged journal gets the result the logic allows, not the one it asked for.

## Layout

| Folder | What it is |
|---|---|
| `client/` | Phaser 4 scenes (dig site, island and region maps, home) with a React 19 UI on top, Zustand state, Capacitor for Android |
| `api/` | Hono + zod server: sortie commands, offline catch-up of the world, signed guest tokens, rate limiting, a WebSocket for home visits |
| `shared/` | Pure game rules (no DOM), JSON content and balance data, and translations (11 locale folders; coverage varies) |

Tests: Vitest in `shared/` and `api/`.

## The browser demo

In the demo build the real client runs together with the **real API code**, which runs inside the page on an in-memory store. `fetch` calls to `/api/*` are answered by it, so no server is needed. Node-only modules used by the API (`node:crypto`, `Buffer`, file system) are replaced by small browser shims in `client/src/demo/`. The demo is switched on only by `VITE_DEMO=true`; without the flag the app builds and behaves as before.

Not available in the demo: home visits over WebSocket, Google sign-in, payments, ads, saving between reloads.

## Build the demo

Requires Node 20+. `api/` and `shared/` must stay next to `client/` because the demo imports `../api/src`.

```bash
cd shared && npm ci && cd ..
cd api && npm ci && cd ..
cd client && npm ci
VITE_DEMO=true npx vite build --outDir ../demo-dist --emptyOutDir
```

On PowerShell set the variable first: `$env:VITE_DEMO = "true"`. The output in `demo-dist/` uses relative paths and can be served from any static host or sub-folder (about 27 MB, mostly art).

Other scripts: `npm run check` in `shared/` (data validation, types, tests), `npm test` in `api/`, `npm run build` in `client/`.

## Notes

- The code was written with AI assistance. The art is AI-generated and finished with scripts; the licences of third-party fonts (Nunito, Caveat) were not audited.
- Comments were cleaned for publication: Russian comments were removed except for short English summaries at the top of the core modules. Game texts and tool console messages are still partly in Russian.
- `api/` is a snapshot of a working copy that was ahead of the committed history, and `shared/locales` carries a few UI texts that the client already used.
