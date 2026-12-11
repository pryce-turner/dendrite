#!/usr/bin/env tsx
import { loadConfig, resolveVaultPath } from "../lib/config";
import { loadVault } from "../lib/vault";
import type { VaultWarning } from "../lib/types";

function main(): void {
  const config = loadConfig();
  const vault = loadVault(true);
  const warnings: VaultWarning[] = [...vault.warnings];
  for (const note of vault.notes) {
    if (note.isConcept) continue;
    if (note.questions.length > 0 && note.questions.length < 2) {
      warnings.push({ file: note.path, message: `only ${note.questions.length} valid quiz question (quality bar is 2–5)`, severity: "warning" });
    }
    if (note.cards.length > 0 && note.cards.length < 3 && !note.cards.every((card) => card.highlightId)) {
      warnings.push({ file: note.path, message: `only ${note.cards.length} card(s) (quality bar is 3–8)`, severity: "warning" });
    }
    if (note.cards.length === 0 && note.questions.length > 0) {
      warnings.push({ file: note.path, message: "legacy ## Quiz only: write ## Cards (one specific concept per card) instead", severity: "warning" });
    }
  }
  const linked = new Set<string>();
  for (const edge of vault.graph.edges) {
    linked.add(edge.from);
    linked.add(edge.to);
  }
  for (const note of vault.notes) {
    if (!linked.has(note.id) && !note.path.includes("VAULT_SPEC")) {
      warnings.push({ file: note.path, message: "orphan note: no wikilinks in or out", severity: "warning" });
    }
  }
  const errors = warnings.filter((warning) => warning.severity === "error");
  const notices = warnings.filter((warning) => warning.severity === "warning");
  const byFile = new Map<string, VaultWarning[]>();
  for (const warning of warnings) {
    const list = byFile.get(warning.file) ?? [];
    list.push(warning);
    byFile.set(warning.file, list);
  }
  console.log(`Vault: ${resolveVaultPath(config)}`);
  console.log(`Notes: ${vault.notes.length} (${vault.feedNotes.length} feed-ready), domains: ${vault.domains.join(", ") || "none"}`);
  for (const [file, list] of [...byFile.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`\n${file}`);
    for (const warning of list) console.log(`  ${warning.severity === "error" ? "ERROR" : "warn "}  ${warning.message}`);
  }
  console.log(`\n${errors.length} error(s), ${notices.length} warning(s).`);
  if (errors.length > 0) {
    console.log("Fix the errors above, then run `npm run vault:lint` again.");
    process.exitCode = 1;
  } else console.log("Vault is valid.");
}

main();
