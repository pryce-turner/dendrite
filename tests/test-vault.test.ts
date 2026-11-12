import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadVault, invalidateVaultCache } from "../lib/vault";

const original = process.env.KNOWLEDGE_VAULT_PATH;

afterEach(() => {
  if (original === undefined) delete process.env.KNOWLEDGE_VAULT_PATH;
  else process.env.KNOWLEDGE_VAULT_PATH = original;
  invalidateVaultCache();
});

describe("test vault fixture", () => {
  it("contains the full seed without lint errors", () => {
    process.env.KNOWLEDGE_VAULT_PATH = path.join(process.cwd(), "test-vault");
    invalidateVaultCache();
    const vault = loadVault(true);
    expect(vault.feedNotes).toHaveLength(15);
    expect(vault.domains).toEqual(["economics", "physics"]);
    expect(vault.warnings.filter((warning) => warning.severity === "error")).toEqual([]);
    expect(vault.byId["conservation-of-energy"]).toBeTruthy();
    expect(vault.byId["kinetic-energy"]).toBeTruthy();
    expect(vault.byId["supply-and-demand"]).toBeTruthy();
  });
});
