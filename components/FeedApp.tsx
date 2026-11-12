"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedItem, FeedResponse, FeedSettings, Stats } from "@/lib/types";
import { api, postJson } from "./api";
import ExhaustedCard from "./ExhaustedCard";
import Header from "./Header";
import InterestsPanel from "./InterestsPanel";
import NoteModal from "./NoteModal";
import PostCard from "./PostCard";
import QuizCard from "./QuizCard";
import SettingsSheet from "./SettingsSheet";
import { domainLabel } from "./domain";
import { LockIcon } from "./icons";

function mergeItems(previous: FeedItem[], incoming: FeedItem[]): FeedItem[] {
  const result = [...previous];
  let exhausted: FeedItem | null = null;
  for (const item of incoming) {
    if (item.type === "idea") {
      if (result.some((existing) => existing.type === "idea" && existing.idea.id === item.idea.id)) continue;
      result.push(item);
    } else if (item.type === "quiz") {
      if (result.some((existing) => existing.type === "quiz" && existing.quizId === item.quizId)) continue;
      result.push(item);
    } else exhausted = item;
  }
  if (exhausted && !result.some((existing) => existing.type === "exhausted")) result.push(exhausted);
  return result;
}

function SkeletonCard() {
  return (
    <div className="feed-card rounded-2xl px-4 py-4 sm:px-5">
      <div className="skeleton h-4 w-20 rounded-full" /><div className="skeleton mt-3 h-5 w-2/3 rounded-md" />
      <div className="skeleton mt-2 h-3 w-5/6 rounded-full" />
    </div>
  );
}

export default function FeedApp() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [settings, setSettings] = useState<FeedSettings | null>(null);
  const [domains, setDomains] = useState<string[]>([]);
  const [locked, setLocked] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [interestsOpen, setInterestsOpen] = useState(false);
  const [noteId, setNoteId] = useState<string | null>(null);

  const inFlight = useRef(false);
  const seenInFlight = useRef(new Set<string>());
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadMore = useCallback(async (reset = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (reset) {
      setItems([]);
      setExpanded(new Set());
      setLocked(false);
      setHasMore(true);
      setError(null);
      setLoading(true);
    } else setLoadingMore(true);

    try {
      const data = await api<FeedResponse>("/api/feed?limit=8");
      setStats(data.stats);
      setSettings(data.settings);
      setDomains(data.domains);
      setLocked(data.locked);
      setHasMore(data.hasMore);
      setItems((previous) => (reset ? data.items : mergeItems(previous, data.items)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the feed");
    } finally {
      inFlight.current = false;
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadMore(true);
  }, [loadMore]);

  useEffect(() => {
    if (locked || !hasMore || loading) return;
    const element = sentinelRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore(false);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [locked, hasMore, loading, loadingMore, items.length, loadMore]);

  useEffect(() => {
    if (!locked) return;
    let raf = 0;
    const clamp = () => {
      raf = 0;
      const gate = document.querySelector<HTMLElement>('[data-gate="true"]');
      if (!gate) return;
      const rect = gate.getBoundingClientRect();
      const absoluteBottom = rect.bottom + window.scrollY;
      const maxScroll = Math.max(0, absoluteBottom - window.innerHeight + 84);
      if (window.scrollY > maxScroll) window.scrollTo({ top: maxScroll, behavior: "auto" });
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(clamp);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [locked, items.length]);

  const markSeen = useCallback(async (id: string) => {
    if (seenInFlight.current.has(id)) return;
    seenInFlight.current.add(id);
    setItems((previous) =>
      previous.map((item) =>
        item.type === "idea" && item.idea.id === id ? { ...item, idea: { ...item.idea, seen: true } } : item,
      ),
    );
    try {
      const data = await postJson<{ stats: Stats }>("/api/feed/seen", { noteId: id });
      setStats(data.stats);
    } catch {
      // Seen state is optimistic; the next feed load reconciles it.
    } finally {
      seenInFlight.current.delete(id);
    }
  }, []);

  const toggleIdea = useCallback(
    (ideaId: string, seen: boolean) => {
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(ideaId)) next.delete(ideaId);
        else {
          next.add(ideaId);
          if (!seen) void markSeen(ideaId);
        }
        return next;
      });
    },
    [markSeen],
  );

  const openNote = useCallback(
    (id: string) => {
      setNoteId(id);
      void markSeen(id);
    },
    [markSeen],
  );

  const restartFeed = useCallback(() => {
    void loadMore(true);
  }, [loadMore]);

  const onQuizComplete = useCallback(
    (nextStats: Stats) => {
      setStats(nextStats);
      setLocked(false);
      window.setTimeout(() => void loadMore(false), 300);
    },
    [loadMore],
  );

  const continueReading = useCallback(
    (gate: HTMLElement | null) => {
      // Scroll to the first idea *after* the finished gate. The gate itself
      // stays in the DOM, so scrolling relative to the gate (or querying
      // [data-gate="true"]) lands on a position the lock clamp then undoes.
      const scrollToNextIdea = (): boolean => {
        if (!gate) return false;
        for (const idea of document.querySelectorAll<HTMLElement>('[data-testid="idea-post"]')) {
          if (!(idea.compareDocumentPosition(gate) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
          window.scrollTo({
            top: Math.max(0, idea.getBoundingClientRect().top + window.scrollY - 12),
            behavior: "smooth",
          });
          return true;
        }
        return false;
      };

      if (scrollToNextIdea()) return;
      // Nothing follows the gate yet — the next page is still in flight, so any
      // scroll now would be clamped to the current position. Load, then scroll.
      void loadMore(false).then(() => {
        window.requestAnimationFrame(() => {
          if (scrollToNextIdea()) return;
          const bottom = (gate?.getBoundingClientRect().bottom ?? 0) + window.scrollY;
          window.scrollTo({ top: Math.max(0, bottom - 90), behavior: "smooth" });
        });
      });
    },
    [loadMore],
  );

  const scrollToGate = useCallback(() => {
    document.querySelector<HTMLElement>('[data-gate="true"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const activeDomainText = settings?.activeDomains.length
    ? settings.activeDomains.map(domainLabel).join(" + ")
    : domains.map(domainLabel).join(" + ");

  return (
    <div className="min-h-dvh pb-28">
      <Header stats={stats} onOpenSettings={() => setSettingsOpen(true)} onOpenInterests={() => setInterestsOpen(true)} />
      <main className="mx-auto w-full max-w-[680px] px-3 pb-6 pt-3 sm:px-5">
        <div className="flex items-center gap-2 pb-3 pl-0.5 text-[11px] text-stone-400">
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]/70" />{activeDomainText || "Loading domains…"}</span>
          <span className="text-stone-300">/</span>
          <span>Action potential every {settings?.quizEvery ?? 5} ideas</span>
          <span className="ml-auto hidden items-center gap-1 sm:inline-flex"><span className="tabular-nums">{stats?.seenCount ?? 0}</span> seen</span>
        </div>

        <div className="space-y-3">
          {loading && items.length === 0 && <><SkeletonCard /><SkeletonCard /><SkeletonCard /></>}
          {items.map((item, index) => {
            if (item.type === "idea") {
              return (
                <PostCard
                  key={`idea-${item.idea.id}-${index}`}
                  idea={item.idea}
                  expanded={expanded.has(item.idea.id)}
                  onToggle={() => toggleIdea(item.idea.id, item.idea.seen)}
                  onOpenNote={openNote}
                  onInterestSaved={setStats}
                />
              );
            }
            if (item.type === "quiz") {
              return (
                <QuizCard
                  key={`quiz-${item.quizId}`}
                  quiz={item.quiz}
                  stats={stats}
                  onStats={setStats}
                  onComplete={onQuizComplete}
                  onContinue={continueReading}
                />
              );
            }
            return (
              <ExhaustedCard
                key={`exhausted-${index}`}
                domains={item.domains}
                weakest={item.weakest}
                onResurface={restartFeed}
                onOpenNote={openNote}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            );
          })}
        </div>

        {error && (
          <div className="mt-4 rounded-2xl border border-red-200 bg-red-50/80 px-4 py-3 text-[12.5px] text-red-700">
            <p>{error}</p>
            <button type="button" onClick={() => void loadMore(true)} className="mt-2 rounded-lg border border-red-200 bg-white/70 px-2.5 py-1 text-[11.5px] font-medium">Try again</button>
          </div>
        )}

        {!locked && hasMore && (
          <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-8">
            {loadingMore ? (
              <div className="flex items-center gap-2 text-[12px] text-stone-400"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />Finding the next ideas…</div>
            ) : (
              <button type="button" onClick={() => void loadMore(false)} className="rounded-full border border-[var(--line)] bg-white/60 px-3.5 py-1.5 text-[11.5px] font-medium text-stone-500 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)]">Load more ideas</button>
            )}
            <span className="text-[10.5px] text-stone-300">Keep scrolling — it never ends until you have seen it all.</span>
          </div>
        )}

        {!loading && !locked && !hasMore && items.length === 0 && !error && (
          <div className="feed-card mt-3 rounded-2xl px-5 py-8 text-center">
            <h2 className="font-serif text-[19px] font-semibold text-stone-900">No ideas yet</h2>
            <p className="mt-1 text-[13px] text-stone-500">Add some markdown notes to the vault and refresh. The app never writes to it.</p>
          </div>
        )}

        <footer className="pt-8 text-center text-[10.5px] leading-relaxed text-stone-300">
          Read-only Obsidian vault · FSRS review state lives in <code>data/</code>
          <br />No comments, no votes, no outrage. Just ideas.
        </footer>
      </main>

      {locked && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--accent)]/20 bg-[rgba(247,244,238,0.94)] px-3 py-2.5 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[680px] items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--accent)]/10 text-[var(--accent-ink)]"><LockIcon className="h-3.5 w-3.5" /></span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-stone-800">Action potential required to continue</p>
              <p className="truncate text-[10.5px] text-stone-400">The feed is paused until you complete this action potential.</p>
            </div>
            <button type="button" onClick={scrollToGate} className="ml-auto shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-semibold text-white">Start action potential</button>
          </div>
        </div>
      )}

      {interestsOpen && (
        <InterestsPanel onClose={() => setInterestsOpen(false)} onStats={setStats} />
      )}

      {settingsOpen && settings && (
        <SettingsSheet
          settings={settings}
          domains={domains}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            setSettings(next);
            restartFeed();
          }}
        />
      )}

      {noteId && (
        <NoteModal
          key={noteId}
          noteId={noteId}
          onClose={() => setNoteId(null)}
          onOpenNote={(id) => {
            setNoteId(id);
            void markSeen(id);
          }}
        />
      )}
    </div>
  );
}
