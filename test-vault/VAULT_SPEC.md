# Dendrite vault specification

This vault is the single source of truth for Dendrite, a self-hosted learning feed. It is
plain Obsidian-compatible markdown. The app reads it and never writes to it.

If you are an LLM agent maintaining this vault, follow this document exactly,
then run `npm run vault:lint` from the app repository and fix every error before
you finish.

## Golden rules

1. **One atomic idea per note**, stored at `ideas/<Domain>/<Title>.md`.
2. **Never modify or delete a note from the app.** Edit files directly.
3. **Link, do not duplicate.** Search the vault for an existing note before
   creating one. Use `[[Exact note title]]` so Obsidian's graph stays connected.
4. **Every idea note has a domain, 3–6 key points, and 2–5 multiple-choice
   questions**, each with exactly one correct answer.
5. **Cite sources** in frontmatter when possible.
6. **The vault must open cleanly in Obsidian.** Standard markdown, YAML
   frontmatter, and `[[wikilinks]]` only. No app-specific syntax.
7. **Run `npm run vault:lint` after every edit.** Exit code 0 = good.

## Folder layout

```
vault/
  ideas/<domain>/<Title>.md    # feed posts (one atomic idea per note)
  concepts/<Name>.md           # optional hub notes, graph nodes only
  VAULT_SPEC.md                # this file (ignored by the app)
```

- Domain folders are for humans; the app reads the `domain` frontmatter field.
  If it is missing, the parent folder name is used, then `general`.
- Concept hubs are graph nodes. They are not served as feed posts unless they
  also contain a `## Key points` section.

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

## Key points
- Total energy of an isolated system stays constant over time.
- Energy converts between forms without loss of the total.
- Friction converts mechanical energy to heat rather than destroying it.

## Quiz
### Q: A sliding block stops due to friction. What happens to its energy?
- [x] It is converted into thermal energy
- [ ] It is destroyed
- [ ] It is stored as kinetic energy in the floor
- [ ] It becomes mass
Explanation: Friction converts mechanical energy into heat; the total is conserved.

### Q: In an isolated system, which quantity stays constant?
- [x] Total energy
- [ ] Kinetic energy alone
- [ ] Temperature
- [ ] The number of moving objects
Explanation: Isolation means no energy enters or leaves.

## Cards
### Conservation of energy
In an isolated system the total energy stays constant; it only changes form.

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

- `# Title` — the post title. Fall back to the filename if absent.
- `> Hook: ...` — one sentence shown in the collapsed feed card. If absent, the
  first sentence of the first key point is used.
- `## Key points` — the expanded post. Use 3–6 short bullets.
- `## Cards` — the flash cards reviewed in action potentials. Each card is a
  `### <concept>` heading followed by its explanation (1–3 sentences, under
  ~600 characters; blank lines separate paragraphs). The reader sees the
  concept, recalls, reveals the explanation, and rates their recall Forgot /
  Hard / Medium / Easy. Write 3–6 cards per idea; one concept per card, phrased
  so the front alone prompts recall. An optional `Highlight: <id>` line marks a
  card generated from a reader highlight (the id is the highlight's interest id
  from the app state), and the app then shows that highlight as carded.
- `## Quiz` — legacy multiple-choice questions. Each question starts with
  `### Q:`; options are markdown checkboxes, exactly one `[x]`, plus one
  `Explanation:` line. Until a note has `## Cards`, the app shows each question
  as a card (front: the question, back: the correct answer and explanation).
  Once `## Cards` exists the questions are no longer reviewed. An idea needs at
  least one valid card or question.
- `## Related` — 2 or more wikilinks to existing notes, ideally with a short
  em-dash note about the relationship.
- `## Go deeper` — optional static prose shown behind a "Go deeper" toggle on the
  card. Write 1–3 short paragraphs of intuition, an example, or a common
  misconception. The app displays this copy as-is; it is never generated by the
  app.

Any other section is ignored gracefully. Wording aliases (for example
`## Takeaways` for key points) are configurable in `feed.config.json`.

### Wikilinks

- `[[Target]]`, `[[Target|label]]`, and `[[Target#Heading]]` are supported.
- Resolution is case-insensitive and also matches filenames, ids, and aliases.
- Broken links are lint errors. Fix them by creating the note or correcting the
  title. Do not link to assets with `.png`, `.jpg`, `.pdf`, etc. from Related.
- `prereqs` edges are strongest, `Related` links next, and any other body link
  is a weaker edge. All contribute to the graph.

## Quality bar

- **Atomic:** one idea per note. Split a note that covers several ideas.
- **Accurate:** prefer verifiable claims and cite a source.
- **Self-contained:** explain jargon; the reader should not need another tab.
- **Cards:** one concept per card, testing understanding, not trivia. The front
  is a term or a short prompt; the back explains it in plain words.
- **Questions:** test understanding, not trivia. Vary the tested angle; avoid
  "all of the above" and joke options.
- **Links:** connect to at least two existing notes. Check the exact titles.
- **No duplicates:** before adding, search `ideas/` for the concept.
- **Stable ids:** do not change `id`, a card's `###` concept, or question wording
  casually. Review state is keyed by note id plus a hash of the card concept (or
  of the question); renaming a concept creates a new card. A card's explanation
  and the key points can be reworded without affecting review history. The
  reader's own card edits live in app state and are never written to the vault.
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
