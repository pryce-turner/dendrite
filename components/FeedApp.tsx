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

  // The page request in flight, so overlapping callers can wait for it.
  const inFlight = useRef<Promise<void> | null>(null);
  const seenInFlight = useRef(new Set<string>());
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadMore = useCallback(async (reset = false): Promise<void> => {
    // Callers join the request already running instead of issuing another.
    // Never queue a second one: each GET /api/feed advances the server-side
    // cursor, so an extra fetch (e.g. StrictMode's double mount) eats a page.
    if (inFlight.current) return inFlight.current;
    if (reset) {
      setItems([]);
      setExpanded(new Set());
      setLocked(false);
      setHasMore(true);
      setError(null);
      setLoading(true);
    } else setLoadingMore(true);

    const run = (async () => {
      try {
        // A reset is a fresh session: the server re-serves this round's ideas.
        const data = await api<FeedResponse>(`/api/feed?limit=8${reset ? "&resume=1" : ""}`);
        setStats(data.stats);
        setSettings(data.settings);
        setDomains(data.domains);
        setLocked(data.locked);
        setHasMore(data.hasMore);
        setError(null);
        setItems((previous) => (reset ? data.items : mergeItems(previous, data.items)));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the feed");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    })();
    inFlight.current = run;
    try {
      await run;
    } finally {
      if (inFlight.current === run) inFlight.current = null;
    }
  }, []);

  useEffect(() => {
    void loadMore(true);
  }, [loadMore]);

  useEffect(() => {
    // Stop auto-loading after a failure; otherwise the observer re-fires on every
    // render and hammers the API. "Try again" resumes it.
    if (locked || !hasMore || loading || error) return;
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
  }, [locked, hasMore, loading, loadingMore, error, items.length, loadMore]);

  // No scroll clamp while locked: the server sends nothing after the gate, and
  // the footer is hidden, so the page simply ends below it. (A scroll listener
  // that called scrollTo fought touch momentum on phones: the page would stop,
  // then ease back up because html had scroll-behavior: smooth.)

  const markSeen = useCallback(async (id: string) => {
    if (seenInFlight.current.has(id)) return;
    seenInFlight.current.add(id);
    setItems((previous) =>
      previous.map((item) =>
        // A card key marks that card; a note id (opening the whole note) marks all its cards.
        item.type === "idea" && (item.idea.id === id || item.idea.noteId === id) ? { ...item, idea: { ...item.idea, seen: true } } : item,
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
        else next.add(ideaId);
        return next;
      });
      // Only an unseen idea can be toggled with seen=false, and expanding is the
      // only way that happens (markSeen flips it optimistically).
      if (!seen) void markSeen(ideaId);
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
      // Scroll to the first idea *after* the finished gate, which stays in the DOM.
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
      // Nothing follows the gate yet — the next page may still be in flight
      // (loadMore joins it), so wait for it and then scroll.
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
    <div className={`min-h-dvh ${locked ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "pb-[max(2.5rem,env(safe-area-inset-bottom))]"}`}>
      <Header stats={stats} onOpenSettings={() => setSettingsOpen(true)} onOpenInterests={() => setInterestsOpen(true)} />
      <main className="mx-auto w-full max-w-[680px] px-3 pb-6 pt-3 sm:px-5">
        <div className="flex items-center gap-2 pb-3 pl-0.5 text-[11px] text-stone-500">
          <span className="inline-flex min-w-0 items-center gap-1.5"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]/70" /><span className="truncate">{activeDomainText || "Loading domains…"}</span></span>
          <span className="text-stone-300" aria-hidden>/</span>
          <span className="shrink-0">Action potential every {settings?.quizEvery ?? 5} cards</span>
          <span className="ml-auto hidden items-center gap-1 sm:inline-flex"><span className="tabular-nums">{stats?.seenCount ?? 0}</span> seen</span>
        </div>

        <div className="space-y-3">
          {loading && items.length === 0 && <><SkeletonCard /><SkeletonCard /><SkeletonCard /></>}
          {items.map((item, index) => {
            if (item.type === "idea") {
              return (
                <PostCard
                  key={`idea-${item.idea.id}`}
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
          <div role="alert" className="mt-4 rounded-2xl border border-red-200 bg-red-50/80 px-4 py-3 text-[12.5px] text-red-700">
            <p>{error}</p>
            {/* Keep what is already on screen; only start over if nothing loaded. */}
            <button type="button" onClick={() => void loadMore(items.length === 0)} className="mt-2 h-9 rounded-lg border border-red-200 bg-white/70 px-3 text-[12px] font-medium">Try again</button>
          </div>
        )}

        {!locked && hasMore && !loading && !error && (
          <div ref={sentinelRef} className="flex flex-col items-center gap-2 py-8">
            {loadingMore ? (
              <div className="flex items-center gap-2 text-[12px] text-stone-400"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />Finding the next ideas…</div>
            ) : (
              <button type="button" onClick={() => void loadMore(false)} className="h-9 rounded-full border border-[var(--line)] bg-white/60 px-4 text-[12px] font-medium text-stone-500 transition hover:border-[var(--accent)]/40 hover:text-[var(--accent-ink)]">Load more ideas</button>
            )}
            <span className="text-[10.5px] text-stone-400">Keep scrolling — it never ends until you have seen it all.</span>
          </div>
        )}

        {!loading && !locked && !hasMore && items.length === 0 && !error && (
          <div className="feed-card mt-3 rounded-2xl px-5 py-8 text-center">
            <h2 className="font-serif text-[19px] font-semibold text-stone-900">No ideas yet</h2>
            <p className="mt-1 text-[13px] text-stone-500">Add some markdown notes to the vault and refresh. The app never writes to it.</p>
          </div>
        )}

        {/* Hidden while locked so there is nothing to scroll to past the gate. */}
        {!locked && (
          <footer className="pt-8 text-center text-[10.5px] leading-relaxed text-stone-400">
            Read-only Obsidian vault · FSRS review state lives in <code>data/</code>
            <br />No comments, no votes, no outrage. Just ideas.
          </footer>
        )}
      </main>

      {locked && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--accent)]/20 bg-[rgba(247,244,238,0.96)] px-3 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-xl">
          <div className="mx-auto flex max-w-[680px] items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--accent)]/10 text-[var(--accent-ink)]"><LockIcon className="h-3.5 w-3.5" /></span>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-stone-800">Action potential required to continue</p>
              <p className="truncate text-[10.5px] text-stone-500">The feed is paused until you complete this action potential.</p>
            </div>
            <button type="button" onClick={scrollToGate} className="ml-auto h-9 shrink-0 rounded-lg bg-[var(--accent)] px-3 text-[12px] font-semibold text-white">Start action potential</button>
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
          noteId={noteId}
          onClose={() => setNoteId(null)}
          onOpenNote={openNote}
        />
      )}
    </div>
  );
}
