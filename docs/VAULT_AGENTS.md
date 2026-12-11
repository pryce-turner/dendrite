# Agent instructions for this vault

Read `VAULT_SPEC.md` in this folder before editing anything. It is the
authoritative format and quality guide for every note.

Quick rules:

- One topic per file in `ideas/<domain>/<Title>.md`; one point per card.
- YAML frontmatter with at least `domain`; include `id`, `tags`, `sources`, and
  `prereqs` when sensible.
- `> Hook:` one-liner, `## Cards` with 3–8 bite-size flash cards
  (`### <specific concept>` then a 1–3 sentence explanation), and `## Related`
  with 2+ `[[wikilinks]]`. Each card is one feed post and one review card.
- No `## Key points` and no `## Quiz`: every point is a card.
- Never rename an existing card's `###` concept; feed progress and review
  history are keyed to it.
- Optionally add `## Go deeper` with 1–3 short paragraphs of intuition, an
  example, or a common misconception. Every card of the note links to it.
- Link to existing notes by exact title. Do not create duplicate notes.
- Never add app-specific syntax. The vault must open cleanly in Obsidian.
- After editing, run `npm run vault:lint` from the app repository and fix all
  errors. Warnings are quality guidance, not permission to skip the check.
- The app is read-only with respect to this vault. Never attempt to modify app
  state or `data/`.
