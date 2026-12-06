# Agent instructions for this vault

Read `VAULT_SPEC.md` in this folder before editing anything. It is the
authoritative format and quality guide for every note.

Quick rules:

- One atomic idea per file in `ideas/<domain>/<Title>.md`.
- YAML frontmatter with at least `domain`; include `id`, `tags`, `sources`, and
  `prereqs` when sensible.
- `> Hook:` one-liner, `## Key points` with 3–6 bullets, `## Cards` with 3–6
  flash cards (`### <concept>` then a 1–3 sentence explanation), and
  `## Related` with 2+ `[[wikilinks]]`. Existing `## Quiz` sections are legacy:
  keep them, but don't add new ones.
- Never rename an existing card's `###` concept; review history is keyed to it.
- Optionally add `## Go deeper` with 1–3 short paragraphs of intuition, an
  example, or a common misconception. This is shown as static copy on the card.
- Link to existing notes by exact title. Do not create duplicate notes.
- Never add app-specific syntax. The vault must open cleanly in Obsidian.
- After editing, run `npm run vault:lint` from the app repository and fix all
  errors. Warnings are quality guidance, not permission to skip the check.
- The app is read-only with respect to this vault. Never attempt to modify app
  state or `data/`.
