# Dendrite vault specification

This vault is the single source of truth for Dendrite, a self-hosted learning feed. It is
plain Obsidian-compatible markdown. The app reads it and never writes to it.

If you are an LLM agent maintaining this vault, follow this document exactly,
then run `npm run vault:lint` from the app repository and fix every error before
you finish.

## Golden rules

1. **One topic per note, one concept per card.** Notes are stored at
   `ideas/<Domain>/<Title>.md`; the note groups the cards, the cards are the
   content.
2. **Never modify or delete a note from the app.** Edit files directly.
3. **Link, do not duplicate.** Search the vault for an existing note before
   creating one. Use `[[Exact note title]]` so Obsidian's graph stays connected.
4. **Every idea note has a domain and a `## Cards` section of 3–8 bite-size
   flash cards.** There is no `## Key points` and no `## Quiz`: every point the
   note makes is its own card.
5. **Cite sources** in frontmatter when possible.
6. **The vault must open cleanly in Obsidian.** Standard markdown, YAML
   frontmatter, and `[[wikilinks]]` only. No app-specific syntax.
7. **Run `npm run vault:lint` after every edit.** Exit code 0 = good.

## Folder layout

```
vault/
  ideas/<domain>/<Title>.md    # one topic per note; each card is a feed post
  concepts/<Name>.md           # optional hub notes, graph nodes only
  VAULT_SPEC.md                # this file (ignored by the app)
```

- Domain folders are for humans; the app reads the `domain` frontmatter field.
  If it is missing, the parent folder name is used, then `general`.
- Concept hubs are graph nodes. They are not served in the feed unless they
  also contain a `## Cards` section.

## Idea note format

```markdown
---
domain: physics
tags: [mechanics, energy]
created: 2026-11-11
sources: ["https://example.com/article"]
prereqs: ["[[Kinetic energy]]"]
id: conservation-of-energy      # optional stable id; default = slugified filename
aliases: [Energy conservation]  # optional
---

# Conservation of energy

> Hook: Energy is never created or destroyed, only transformed.

## Cards
### Conservation of energy
In an isolated system the total energy stays constant; it only changes form.

### Energy changes form without changing the total
Energy converts between kinetic, potential and thermal forms, and the sum
stays the same at every step.

### Where friction's energy goes
Friction turns ordered motion into heat. The mechanical energy is gone, but the
total is conserved as thermal energy.
Highlight: 0c0cdaf1-2648-486a-9383-db64a09341a3

## Related
- [[Kinetic energy]] — a form that can convert to potential
- [[Thermodynamics first law]] — formalizes this as the first law

## Go deeper
Friction feels like loss because the useful ordered motion is gone, but the energy
is still there as microscopic jiggling. The second law explains why that direction
is overwhelmingly likely.
```

### Frontmatter

| Field | Required | Notes |
| --- | --- | --- |
| `domain` | yes (fallback exists) | Lowercase slug, e.g. `physics`, `rust`, `economics`. |
| `tags` | no | YAML list or comma-separated string. |
| `created` | no | `YYYY-MM-DD`. |
| `sources` | no | List of URLs or citations. |
| `prereqs` | no | List of wikilinks that should be learned first. |
| `id` | no | Stable, unique slug. Renaming the filename keeps review history. |
| `aliases` | no | Extra names that wikilinks may target. |

### Sections

- `# Title` — the note's topic. Each of its cards shows it as a small label
  above the card's concept. Falls back to the filename if absent.
- `> Hook: ...` — one sentence summarising the note, shown when the whole note
  is opened from a link. If absent, the first sentence of the first card is used.
- `## Cards` — the content. **Every card is one feed post (learning mode), and
  the same card is reviewed in action potentials (recall mode).** Each card is
  a `### <concept>` heading followed by its explanation (1–3 sentences, under
  ~600 characters; blank lines separate paragraphs). The concept is a
  *specific* title for exactly one point, phrased so the front alone prompts
  recall ("Why depth cannot resolve a tandem repeat", not "Long reads"). The
  feed shows the concept and reveals the explanation when expanded; a review
  shows the concept, the reader recalls, reveals, and rates Forgot / Hard /
  Medium / Easy. Write 3–8 cards per note, in the order a reader should meet
  them. An optional `Highlight: <id>` line marks a card generated from a reader
  highlight (the id is the highlight's interest id from the app state), and the
  app then shows that highlight as carded.
- No `## Key points` and no `## Quiz`. A point worth making is a card. (The app
  still reads a legacy `## Quiz` in a note that has no cards, showing each
  question as a card, but never write one.)
- `## Related` — 2 or more wikilinks to existing notes, ideally with a short
  em-dash note about the relationship.
- `## Go deeper` — optional static prose shown behind a "Go deeper" toggle on the
  card. Write 1–3 short paragraphs of intuition, an example, or a common
  misconception. The app displays this copy as-is; it is never generated by the
  app.

Any other section is ignored gracefully. Wording aliases (for example
`## Flashcards` for cards) are configurable in `feed.config.json`.

### Wikilinks

- `[[Target]]`, `[[Target|label]]`, and `[[Target#Heading]]` are supported.
- Resolution is case-insensitive and also matches filenames, ids, and aliases.
- Broken links are lint errors. Fix them by creating the note or correcting the
  title. Do not link to assets with `.png`, `.jpg`, `.pdf`, etc. from Related.
- `prereqs` edges are strongest, `Related` links next, and any other body link
  is a weaker edge. All contribute to the graph.

## Quality bar

- **Bite-size:** one point per card. If an explanation needs "and also", split
  it into two cards. A note is a topic; split it when its cards stop sharing one.
- **Accurate:** prefer verifiable claims and cite a source.
- **Self-contained:** explain jargon; the reader should not need another tab.
- **Cards:** one concept per card, testing understanding, not trivia. The front
  is a specific term or short prompt; the back explains it in plain words and
  stands on its own, because the reader meets it alone in the feed.
- **Links:** connect to at least two existing notes. Check the exact titles.
- **No duplicates:** before adding, search `ideas/` for the concept.
- **Stable ids:** do not change `id` or a card's `###` concept casually. Feed
  progress and review state are keyed by note id plus a hash of the card
  concept; renaming a concept creates a new, unseen card. A card's explanation
  can be reworded without affecting either. The reader's own card edits live in
  app state and are never written to the vault.
- **Never write secrets** or private data into the vault.

## Adding content with an LLM agent

Point the agent at this file (and/or `AGENTS.md`) and give it the vault path.
A reliable loop is:

1. Read relevant existing notes and `feed.config.json` aliases.
2. Draft or update one note in the format above.
3. Add `[[links]]` to existing notes (and add backlinks where useful).
4. Run `npm run vault:lint`.
5. Fix errors and warnings, then repeat for the next note.

The app re-indexes on each request using file mtimes, so new valid notes appear
without a restart. A "Refresh vault" action is also available in Settings.
