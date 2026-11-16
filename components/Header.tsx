"use client";

import Link from "next/link";
import type { Stats } from "@/lib/types";
import { BoltIcon, FlameIcon, GraphIcon, InboxIcon, SettingsIcon } from "./icons";

interface HeaderProps {
  stats: Stats | null;
  onOpenSettings: () => void;
  onOpenInterests: () => void;
}

export default function Header({ stats, onOpenSettings, onOpenInterests }: HeaderProps) {
  const progress = stats && stats.xpForNextLevel > 0 ? Math.min(100, Math.round((stats.xpIntoLevel / stats.xpForNextLevel) * 100)) : 0;
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[rgba(247,244,238,0.82)] backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[680px] items-center gap-2 px-3 sm:px-5">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-lg" aria-label="Dendrite home">
          <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[var(--accent)] text-white shadow-sm">
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M5 5.5h6.5A2.5 2.5 0 0 1 14 8v11a2.5 2.5 0 0 0-2.5-2.5H5v-11Z" strokeLinejoin="round" />
              <path d="M19 5.5h-2.5A2.5 2.5 0 0 0 14 8v11a2.5 2.5 0 0 1 2.5-2.5H19v-11Z" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="truncate font-serif text-[17px] font-semibold tracking-tight text-stone-900">Dendrite</span>
        </Link>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <div className="flex h-8 items-center gap-1 rounded-full border border-orange-200/70 bg-orange-50/80 px-2.5 text-orange-700" title={`${stats?.streak ?? 0} day streak`} aria-label={`${stats?.streak ?? 0} day streak`} role="img">
            <FlameIcon className="h-3.5 w-3.5" />
            <span className="text-xs font-semibold tabular-nums">{stats?.streak ?? 0}</span>
          </div>
          <div className="flex h-8 items-center gap-2 rounded-full border border-[var(--line)] bg-white/70 px-2.5" title={`${stats?.xp ?? 0} XP · level ${stats?.level ?? 1}`} aria-label={`${stats?.xp ?? 0} XP, level ${stats?.level ?? 1}`} role="img">
            <BoltIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="text-xs font-semibold tabular-nums text-stone-700">{stats?.xp ?? 0}</span>
            <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-stone-200 sm:block">
              <span className="block h-full rounded-full bg-[var(--accent)] transition-[width] duration-500" style={{ width: `${progress}%` }} />
            </span>
            <span className="hidden text-[11px] font-medium text-stone-500 sm:inline">Lv {stats?.level ?? 1}</span>
          </div>
          <button
            type="button"
            onClick={onOpenInterests}
            className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-500 transition hover:bg-white/80 hover:text-stone-800"
            aria-label={`Open interest inbox${stats?.unsentInterests ? `, ${stats.unsentInterests} waiting` : ""}`}
            title="Interest inbox"
          >
            <InboxIcon className="h-4 w-4" />
            {(stats?.unsentInterests ?? 0) > 0 && (
              <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-semibold leading-none text-white">
                {(stats?.unsentInterests ?? 0) > 99 ? "99+" : stats?.unsentInterests}
              </span>
            )}
          </button>
          <Link href="/graph" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-500 transition hover:bg-white/80 hover:text-stone-800" aria-label="Open connectome" title="Connectome">
            <GraphIcon className="h-4 w-4" />
          </Link>
          <button type="button" onClick={onOpenSettings} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-500 transition hover:bg-white/80 hover:text-stone-800" aria-label="Open settings" title="Settings">
            <SettingsIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
