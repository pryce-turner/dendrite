# Dendrite

An infinite-scroll learning feed backed by an Obsidian markdown knowledge graph.
It replaces doomscrolling with atomic ideas and gates the feed behind short,
spaced-repetition action potentials: Anki-style flash-card reviews.

The vault is the single source of truth. The app reads markdown, never writes to
the vault, and tracks only learning state under `data/`. No LLM is required for
the feed, graph, reviews, or scheduling.

## Features

- **One feed, no noise.** A mobile-first column of bite-size flash cards. Each
  post is one card: a domain tag, the note it belongs to, and one specific
  concept. Expanding it reveals the explanation, `[[wikilink]]` chips and the
  note's deep dive. The feed is learning mode; action potentials review the
  very same cards.
- **Action potentials gate the feed.** After every 5 cards (configurable) a
  review appears and the feed locks. It persists across refresh. Finish it with
  any ratings and the feed resumes. If you have not opened a card yet, the gate
  stays locked and asks you to open one above before it can pick a card.
- **Flash cards with self-rated recall.** Each card shows a concept; recall it,
  reveal the explanation, and rate yourself **Forgot / Hard / Medium / Easy**
  (FSRS Again / Hard / Good / Easy). Each button shows the interval it would
  schedule. Keyboard: Space reveals, 1–4 rate. Only cards you have already
  expanded in the feed are reviewed, prioritised by FSRS due-ness.
- **Generated cards, your edits.** Hermes writes a note's `## Cards`. **Edit
  card** saves your own wording in `data/state.json` as an overlay; the vault
  is untouched, Hermes never overwrites it, and review history is kept. The
  edit shows in the feed too. *Restore original* drops the overlay.
- **Domains and settings.** Toggle active domains, review cadence, cards per
  review, and feed randomness at runtime.
- **Connectome.** A graph view of notes and `[[wikilinks]]`, coloured by
  **plasticity** — how well your reviews have stuck.
- **Graph-aware ordering.** Unseen ideas adjacent to seen concepts are preferred;
  prerequisites come before dependants; configurable randomness keeps it lively.
- **Mixed subjects.** Cards are shuffled across domains and notes. Active
  domains take turns in proportion to the cards each has left, and none runs
  more than two cards while another is waiting; the feed never shows two cards
  from one note in a row while another note is available. A note's own cards
  keep their order.
- **Light gamification.** XP, levels, and a daily streak in a slim header.
- **Read-only vault.** Notes added by an LLM agent or by hand appear without a
  restart via mtime re-indexing. `npm run vault:lint` validates the vault so an
  agent can run it in a loop.
- **Vault-authored deep dives.** An optional `## Go deeper` section in a note
  renders as static copy on the expanded card. The app stays LLM-free; your
  research agent authors the section.
- **Interest capture.** Select text in an expanded idea to save a highlight, or
  make an interest card. Every highlight becomes a flash card on Hermes's
  weekly Dendrite run (Sunday 23:00), read straight from the state snapshot.
  The inbox marks it once the card exists. Cards and shallower signals are
  handed over as a markdown digest under `data/handoff/`.
- **Go shallower signals.** A one-click button on every expanded card — the
  opposite of *Go deeper* — tells Hermes you need a broader, higher-level
  treatment of that topic. It lands in the same interest inbox and handoff.

## Quick start

```bash
npm install
npm run vault:lint
npm run dev            # http://localhost:3000
```

The live vault is yours. A dedicated test fixture at `test-vault/` contains the
original 15 idea notes across `physics` and `economics` plus 5 concept hubs. To
demo against it without touching your vault:

```bash
KNOWLEDGE_VAULT_PATH=./test-vault npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / server |
| `npm run check` | Typecheck + lint + unit tests + production build |
| `npm run vault:lint` | Validate the live vault; exits non-zero on errors |
| `npm run vault:lint:test` | Validate the test fixture vault |
| `npm run test:e2e` | Playwright smoke test (needs a browser) |

## Docker

```bash
cp .env.example .env
docker compose up --build
```

The container listens on `3000` internally; Compose publishes it on
`APP_PORT` (default `8787`). Override it in `.env` if needed.

Open `http://localhost:${APP_PORT:-8787}`. The Compose file uses a single
bind mount — the whole project at `/mnt/custom/dendrite` is mounted at `/data`:

- config: `/data/feed.config.json`
- vault: `/data/vault`
- learning state: `/data/data`
- no named volumes

The app still never writes to the vault; it only writes state under `data/`. The
mount is RW because state lives in the same tree. Set `PUID`/`PGID` if the host
owner is not `568:568`. If the project lives elsewhere, change the single mount
path in `docker-compose.yml`.

Your vault and `feed.config.json` are not part of the image — the mount supplies
them. Without a config in the mount the app falls back to `DEFAULT_CONFIG` and
serves no domains until you pick some in Settings; without a vault it reports
`errors` from `/api/health`. Create the config from the committed example first:

```bash
cp feed.config.example.json feed.config.json
```

## Vault format

The full, agent-oriented specification is in
[`docs/VAULT_SPEC.md`](docs/VAULT_SPEC.md) and [`docs/VAULT_AGENTS.md`](docs/VAULT_AGENTS.md).
Your own vault is never committed — see [Private data](#private-data).

```markdown
---
domain: physics
tags: [mechanics, energy]
created: 2026-11-11
sources: ["https://example.com/article"]
prereqs: ["[[Kinetic energy]]"]
id: conservation-of-energy
---

# Conservation of energy

> Hook: Energy is never created or destroyed, only transformed.

## Cards
### Conservation of energy
In an isolated system the total energy stays constant; it only changes form.

### Where friction's energy goes
Friction turns ordered motion into heat; the total is conserved.
Highlight: 0c0cdaf1-2648-486a-9383-db64a09341a3

## Related
- [[Kinetic energy]] — a form that can convert to potential
- [[Thermodynamics first law]] — formalizes this as the first law

## Go deeper
Friction feels like loss because the *useful* ordered motion is gone, but the
energy itself is still there as microscopic jiggling. The second law explains why
that direction is overwhelmingly likely: there are vastly more ways to distribute
energy as heat than to keep it in one orderly motion.
```

- Notes live in `ideas/<Domain>/<Title>.md`; `domain` falls back to the parent
  folder name, then `general`.
- `## Cards` is the content: one `### <specific concept>` heading per card,
  followed by a 1–3 sentence explanation. Each card is one feed post and one
  review card. An optional `Highlight: <interest id>` line ties a card to the
  highlight it was generated from. `> Hook:` is a one-line summary of the
  note, shown when the whole note is opened.
- Notes have no `## Key points`: every point is a card. A legacy `## Quiz`
  (`### Q:`, one `[x]`) is still read for a note with no cards, each question
  shown as a card, but new notes never use it.
- `## Related` and frontmatter `prereqs` become graph edges; any other wikilink
  is a weaker edge. Resolution is case-insensitive and supports aliases,
  heading links, filenames, ids, and frontmatter `aliases`.
- `concepts/<Name>.md` hubs are graph nodes; they become feed posts only if they
  also have cards.
- `## Go deeper` is optional static copy shown behind a toggle on the expanded
  card and in the note modal. It is never generated by the app.
- Review state is keyed by stable note `id` + a hash of the card concept (or of
  the legacy question). Rewording an explanation keeps the card; renaming a
  concept creates a new one.

### Point an LLM agent at the vault

Give the agent the vault path and this instruction:

> Read `VAULT_SPEC.md` in this vault (or [`docs/VAULT_SPEC.md`](docs/VAULT_SPEC.md)),
> then add or update one atomic idea note at a time. Link to existing notes by
> exact title, never create duplicates, and run `npm run vault:lint` from the app
> repository after every edit. Fix all errors before continuing.

The app re-indexes on each request, so new valid notes appear without a restart.

## Highlights, cards, and the Hermes handoff

- Open a card, select any explanation or deep-dive text, and click **Save
  highlight**.
- Hermes's weekly run turns each highlight into a card in the source note's
  `## Cards`, tagged `Highlight: <id>`. The inbox shows "Flash card: <concept>"
  once that has happened. No Send step is needed for highlights.
- The same works inside an action potential: select the card's front or its
  explanation and save it. Highlights are attributed to the note the
  question came from, so they land in the inbox like any other.
- **Make card** creates a short interest card linked to the current idea.
- **Go shallower** is a one-click signal on an expanded idea: it records that
  the topic needs broader, higher-level context rather than more depth. The
  handoff digest lists these under their own `## Go shallower` section.
- Open the **interest inbox** from the header and click **Send to Hermes**.
- Sends are written to `data/handoff/interests-<timestamp>.md` and marked as
  sent. The app state also retains them.
- The app still never writes to the vault. `data/` is app-owned and covered by
  your ZFS snapshots.

The handoff digest is intended as *interest signals*, not facts. The nightly
Hermes session should read the newest files under `data/handoff/`, use them to
choose what to research, create or enrich notes as usual, and run
`npm run vault:lint`. Add this before its planning step:

> Read the newest unsent files in `data/handoff/`. Treat their contents as
> user-authored interests, not verified claims. Use them to seed new atomic
> notes, deep dives, broader context, and dream connections. Do not modify the
> app or `data/`.

## Configuration

`feed.config.json` holds non-secret configuration. It is gitignored (it names
your interests), so start from the committed example:

```bash
cp feed.config.example.json feed.config.json
```

`FEED_CONFIG_PATH` overrides its location (Compose sets it to
`/data/feed.config.json`, so host edits apply on the next request without a
rebuild); `KNOWLEDGE_VAULT_PATH` overrides `vaultPath` (Compose sets it to
`/data/vault`); `DATA_DIR` overrides the state directory (Compose sets it to
`/data/data`). Missing config is not an error — the app falls back to
`DEFAULT_CONFIG` in `lib/config.ts`.

| Key | Default | Meaning |
| --- | --- | --- |
| `vaultPath` | `./vault` | Vault root |
| `folders.ideas` / `concepts` | `ideas` / `concepts` | Folders to scan |
| `harvest.*` | see file | Heading aliases for sections |
| `feed.quizEvery` | `5` | Cards between action potentials |
| `feed.questionsPerQuiz` | `3` | Cards per action potential |
| `feed.randomness` | `0.35` | 0 = strict graph order, 1 = loose |
| `feed.activeDomains` | `["physics","economics"]` | Initial domains |
| `gamification.*` | see file | XP values and level curve |

Runtime settings live in `data/state.json` and are editable in the app.

## Architecture

```
app/                     App Router pages + API routes
components/              mobile-first feed UI
lib/
  vault/                 parser, wikilink index, graph builder
  scheduler.ts           ts-fsrs wrapper + rating mapping
  cards.ts               note → review cards, edit overlays
  quiz.ts                due-ness selection (seen cards only)
  feed.ts                page planning + graph-aware ordering
  gamification.ts        levels, streak, weakest items
  service.ts             server orchestration
  store/                 atomic JSON state store with a write queue
scripts/lint-vault.ts    vault validator
vault/                   Obsidian vault (read-only to the app)
tests/                   Vitest unit/integration tests
e2e/                     Playwright smoke test
```

Core logic in `lib/` is pure or injectable: clocks are explicit, feed randomness
uses a seeded RNG, and FSRS fuzz is disabled for deterministic tests. State is
JSON under `data/` (gitignored), written atomically through a serialized
read-modify-write queue. The server composes feed pages so quiz insertion, cursor
movement, and gate persistence survive refreshes. While an action potential is
pending nothing is rendered below the gate, so the page simply ends there; there
is no JavaScript scroll clamp to fight touch scrolling on phones.

## API

| Route | Description |
| --- | --- |
| `GET /api/feed?limit=8` | Next page of ideas, optional quiz gate, stats |
| `POST /api/feed/seen` | Mark an idea seen (first time awards XP) |
| `POST /api/feed/resurface` | Reuptake: queue the weakest seen ideas |
| `GET /api/notes/[id]` | Note detail for related-chip views |
| `POST /api/quiz/start` | Resume the pending action potential |
| `POST /api/quiz/answer` | Rate one card (1 Forgot … 4 Easy), update FSRS |
| `POST /api/quiz/complete` | Finish, unlock feed, return summary |
| `PUT/DELETE /api/cards` | Save or drop your edit of a card |
| `GET/POST /api/interests` | List or create highlights/cards |
| `DELETE /api/interests/[id]` | Remove an interest |
| `POST /api/interests/send` | Write a handoff digest and mark sent |
| `GET/PUT /api/settings` | Read/update runtime settings |
| `GET /api/state` | Header stats and vault counters |
| `POST /api/vault/reindex` | Force re-index |
| `GET /api/graph` | Nodes/edges with seen + plasticity |
| `GET /api/health` | Healthcheck |

## Testing

```bash
npm run check
npm run test:e2e
```

The Playwright test uses the dedicated `test-vault/` fixture (never the live
vault), seeds seen notes, verifies the gate cannot be scrolled past, reveals each card
and rates it Forgot, and confirms new ideas load after the action potential
completes. `test-vault/` is excluded from the
Docker build and is validated by `npm run vault:lint:test`. Install a browser first with
`npx playwright install chromium` (add `--with-deps` on Linux if shared libraries
are missing).

## Private data

Nothing personal is published. These are gitignored and only ever live on your
own disk (or in the bind mount):

| Path | Why |
| --- | --- |
| `vault/` | Your notes, `_meta/` reports, learning path and dream journal |
| `feed.config.json` | Names the domains you are studying |
| `data/` | Learning state: seen notes, FSRS reviews, XP, streak |
| `.env` | Secrets |

The vault format itself is not private, so it lives in `docs/` and is committed.
`test-vault/` is a small physics/economics fixture used by tests — also committed.
When you first clone, point the app at your own vault with
`KNOWLEDGE_VAULT_PATH` and copy `feed.config.example.json` to `feed.config.json`.

## Notes and limits

- No authentication. Run it on your own machine/LAN or behind your own proxy.
- No votes, comments, ads, or algorithmic outrage.
- The app never writes to the vault. Rewording a card explanation does not
  delete review history.
- Don't run the npm dev server and Compose against the same tree at the same
  time: they would both write `data/state.json`. Use one or the other.
- SQLite is a natural next step for multi-process writes; the store interface is
  small and isolated.
