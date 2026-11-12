import { loadConfig, resolveVaultPath } from "@/lib/config";
import { noStore } from "@/lib/api";
import { loadVault } from "@/lib/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const config = loadConfig();
  const vault = loadVault();
  return noStore({
    ok: true,
    vault: resolveVaultPath(config),
    notes: vault.notes.length,
    feedReady: vault.feedNotes.length,
    domains: vault.domains,
    warnings: vault.warnings.length,
    errors: vault.warnings.filter((warning) => warning.severity === "error").length,
  });
}
