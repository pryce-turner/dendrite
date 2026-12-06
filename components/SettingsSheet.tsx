"use client";

import { useState } from "react";
import type { FeedSettings } from "@/lib/types";
import { api } from "./api";
import { domainLabel } from "./domain";
import { RefreshIcon, XIcon } from "./icons";
import Sheet from "./Sheet";

interface SettingsSheetProps {
  settings: FeedSettings;
  domains: string[];
  onClose: () => void;
  onSaved: (settings: FeedSettings) => void;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.round(Number(raw));
  if (!raw.trim() || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function NumberField({ label, unit, value, onChange, min, max, fallback }: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  fallback: number;
}) {
  return (
    <label className="block rounded-xl border border-[var(--line)] bg-white/55 px-3 py-2.5">
      <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500">{label}</span>
      <span className="mt-1 flex items-baseline gap-1.5">
        {/* Kept as text while typing so the field can be cleared; clamped on blur and save. */}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => onChange(String(clampInt(value, min, max, fallback)))}
          className="w-16 bg-transparent text-[19px] font-semibold tabular-nums text-stone-900 outline-none"
        />
        <span className="text-[11.5px] text-stone-500">{unit}</span>
      </span>
    </label>
  );
}

export default function SettingsSheet({ settings, domains: initialDomains, onClose, onSaved }: SettingsSheetProps) {
  const [domains, setDomains] = useState(initialDomains);
  const [activeDomains, setActiveDomains] = useState<string[]>(settings.activeDomains);
  const [quizEvery, setQuizEvery] = useState(String(settings.quizEvery));
  const [questionsPerQuiz, setQuestionsPerQuiz] = useState(String(settings.questionsPerQuiz));
  const [randomness, setRandomness] = useState(Math.round(settings.randomness * 100));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vaultMessage, setVaultMessage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  function toggleDomain(domain: string) {
    setActiveDomains((current) => {
      if (current.includes(domain)) {
        const next = current.filter((item) => item !== domain);
        return next.length === 0 ? current : next;
      }
      return [...current, domain];
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ settings: FeedSettings }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          activeDomains,
          quizEvery: clampInt(quizEvery, 1, 50, settings.quizEvery),
          questionsPerQuiz: clampInt(questionsPerQuiz, 1, 10, settings.questionsPerQuiz),
          randomness: randomness / 100,
        }),
      });
      onSaved(result.settings);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings");
    } finally {
      setSaving(false);
    }
  }

  async function refreshVault() {
    setRefreshing(true);
    setVaultMessage(null);
    try {
      const result = await api<{ notes: number; domains: string[]; warnings: number }>("/api/vault/reindex", { method: "POST" });
      // Newly added domains become selectable without reopening the sheet.
      setDomains(result.domains);
      setActiveDomains((current) => {
        const kept = current.filter((domain) => result.domains.includes(domain));
        return kept.length > 0 ? kept : current;
      });
      setVaultMessage(`Indexed ${result.notes} notes in ${result.domains.length} domains${result.warnings ? ` · ${result.warnings} warning(s)` : ""}.`);
    } catch (err) {
      setVaultMessage(err instanceof Error ? err.message : "Could not refresh the vault");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Sheet onClose={onClose} closeLabel="Close settings" labelledBy="settings-title" maxWidth="max-w-[520px]">
      <div className="flex items-start gap-3">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-stone-500">Feed settings</p>
          <h2 id="settings-title" className="mt-0.5 font-serif text-[22px] font-semibold tracking-tight text-stone-900">Tune your feed</h2>
        </div>
        <button type="button" onClick={onClose} className="-mr-2 -mt-1 ml-auto grid h-10 w-10 place-items-center rounded-full text-stone-500 transition hover:bg-white/70 hover:text-stone-800" aria-label="Close"><XIcon className="h-4 w-4" /></button>
      </div>

      <section className="mt-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-500">Active domains</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {domains.length === 0 && <p className="text-[12.5px] text-stone-500">No domains found. Add notes to the vault, then refresh.</p>}
          {domains.map((domain) => {
            const checked = activeDomains.includes(domain);
            return (
              <button key={domain} type="button" onClick={() => toggleDomain(domain)} aria-pressed={checked} className={`min-h-9 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition ${checked ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent-ink)]" : "border-[var(--line)] bg-white/60 text-stone-500 hover:border-stone-300"}`}>{domainLabel(domain)}</button>
            );
          })}
        </div>
      </section>

      <section className="mt-5 grid grid-cols-2 gap-3">
        <NumberField label="Review every" unit="ideas" value={quizEvery} onChange={setQuizEvery} min={1} max={50} fallback={settings.quizEvery} />
        <NumberField label="Cards" unit="per review" value={questionsPerQuiz} onChange={setQuestionsPerQuiz} min={1} max={10} fallback={settings.questionsPerQuiz} />
      </section>

      <section className="mt-3 rounded-xl border border-[var(--line)] bg-white/55 px-3 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="feed-randomness" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500">Feed randomness</label>
          <span className="text-[12px] font-medium tabular-nums text-stone-500">{randomness}%</span>
        </div>
        <input id="feed-randomness" type="range" min={0} max={100} step={5} value={randomness} onChange={(e) => setRandomness(Number(e.target.value))} className="mt-2 h-6 w-full accent-[var(--accent)]" />
        <p className="mt-1 text-[11px] leading-relaxed text-stone-500">Lower keeps graph neighbours and prerequisites together; higher mixes domains more freely.</p>
      </section>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={refreshVault} disabled={refreshing} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--line)] bg-white/60 px-3 text-[12px] font-medium text-stone-600 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)] disabled:opacity-60">
          <RefreshIcon className="h-3.5 w-3.5" />{refreshing ? "Refreshing…" : "Refresh vault"}
        </button>
        <span className="text-[11px] text-stone-500">Read-only · mtime cached</span>
      </div>
      <div aria-live="polite">
        {vaultMessage && <p className="mt-2 text-[11.5px] text-[var(--accent-ink)]">{vaultMessage}</p>}
        {error && <p className="mt-2 text-[11.5px] text-red-600">{error}</p>}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-4">
        <button type="button" onClick={onClose} className="h-10 rounded-xl px-3 text-[13px] font-medium text-stone-500 transition hover:bg-white/70 hover:text-stone-800">Cancel</button>
        <button type="button" onClick={save} disabled={saving || activeDomains.length === 0} className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">{saving ? "Saving…" : "Save & reload feed"}</button>
      </div>
    </Sheet>
  );
}
