"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicQuizAttempt, PublicQuizQuestion, RatingIntervals, Stats } from "@/lib/types";
import { api, postJson } from "./api";
import { HighlightBar, HighlightNotice, useHighlight } from "./Highlight";
import { BoltIcon, CheckIcon, FlameIcon, LockIcon, PencilIcon } from "./icons";

interface Summary {
  score: number;
  total: number;
  xpGained: number;
  xpFromAnswers: number;
  completionBonus: number;
  stats: Stats;
}

interface QuizCardProps {
  quiz: PublicQuizAttempt | null;
  onStats: (stats: Stats) => void;
  onComplete: (stats: Stats) => void;
  onContinue: (gate: HTMLElement | null) => void;
  stats: Stats | null;
}

type Phase = "closed" | "starting" | "active" | "finishing" | "summary";

/** 1 Forgot, 2 Hard, 3 Medium, 4 Easy — FSRS Again/Hard/Good/Easy. */
const RATINGS: { value: number; label: string; interval: keyof RatingIntervals; className: string }[] = [
  { value: 1, label: "Forgot", interval: "again", className: "border-red-200 bg-red-50/80 text-red-800 hover:border-red-300 hover:bg-red-50" },
  { value: 2, label: "Hard", interval: "hard", className: "border-amber-200 bg-amber-50/80 text-amber-900 hover:border-amber-300 hover:bg-amber-50" },
  { value: 3, label: "Medium", interval: "good", className: "border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] text-[var(--accent-ink)] hover:border-[var(--accent)]/45" },
  { value: 4, label: "Easy", interval: "easy", className: "border-sky-200 bg-sky-50/80 text-sky-900 hover:border-sky-300 hover:bg-sky-50" },
];

function originLabel(question: PublicQuizQuestion): string | null {
  if (question.origin === "highlight") return "From your highlight";
  if (question.origin === "quiz") return "From the quiz";
  return null;
}

export default function QuizCard({ quiz, onStats, onComplete, onContinue, stats }: QuizCardProps) {
  const [attempt, setAttempt] = useState<PublicQuizAttempt | null>(quiz);
  const [phase, setPhase] = useState<Phase>("closed");
  const [index, setIndex] = useState(quiz?.answeredCount ?? 0);
  const [revealed, setRevealed] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rating, setRating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftFront, setDraftFront] = useState("");
  const [draftBack, setDraftBack] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const cardStartedAt = useRef(Date.now());
  const sectionRef = useRef<HTMLElement | null>(null);

  const question = attempt?.questions[index];
  const total = attempt?.total ?? 0;
  const answered = attempt?.answeredCount ?? 0;
  const { contentRef, selectedText, saving, notice, save, clear } = useHighlight(question?.noteId, onStats, phase === "active");

  async function finish(current: PublicQuizAttempt) {
    setPhase("finishing");
    setError(null);
    try {
      const data = await postJson<Summary>("/api/quiz/complete", { quizId: current.id });
      setSummary(data);
      setPhase("summary");
      onStats(data.stats);
      onComplete(data.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish the action potential");
      setPhase("active");
    }
  }

  async function start() {
    setPhase("starting");
    setError(null);
    try {
      const data = await postJson<{ quiz: PublicQuizAttempt; stats: Stats }>("/api/quiz/start");
      setAttempt(data.quiz);
      onStats(data.stats);
      setRevealed(false);
      setEditing(false);
      clear();
      if (data.quiz.answeredCount >= data.quiz.total) {
        await finish(data.quiz);
        return;
      }
      setIndex(data.quiz.answeredCount);
      cardStartedAt.current = Date.now();
      setPhase("active");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the action potential");
      setPhase("closed");
    }
  }

  function reveal() {
    if (phase === "active" && !revealed) setRevealed(true);
  }

  async function rate(value: number) {
    if (!attempt || !question || !revealed || rating || editing) return;
    setRating(true);
    setError(null);
    try {
      const data = await postJson<{ stats: Stats; quiz: PublicQuizAttempt }>("/api/quiz/answer", {
        quizId: attempt.id,
        questionIndex: index,
        rating: value,
        elapsedMs: Date.now() - cardStartedAt.current,
      });
      setAttempt(data.quiz);
      onStats(data.stats);
      // A held selection belongs to the note of the card being left behind.
      clear();
      setRevealed(false);
      if (index + 1 < data.quiz.total) {
        setIndex(index + 1);
        cardStartedAt.current = Date.now();
      } else {
        await finish(data.quiz);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the rating");
    } finally {
      setRating(false);
    }
  }

  // Anki keys: Space/Enter shows the answer, 1–4 rate it. The listener is
  // attached once and calls the latest handler through a ref.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    onKeyRef.current = (event: KeyboardEvent) => {
      if (phase !== "active" || editing) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (!revealed && (event.key === " " || event.key === "Enter")) {
        if (target?.tagName === "BUTTON") return;
        event.preventDefault();
        reveal();
      } else if (revealed && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        void rate(Number(event.key));
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function openEditor() {
    if (!question) return;
    setDraftFront(question.front);
    setDraftBack(question.back);
    setEditing(true);
    setError(null);
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!question) return;
    setSavingEdit(true);
    setError(null);
    try {
      const data = await api<{ quiz: PublicQuizAttempt | null }>("/api/cards", {
        method: "PUT",
        body: JSON.stringify({ key: question.key, front: draftFront, back: draftBack }),
      });
      if (data.quiz) setAttempt(data.quiz);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the card");
    } finally {
      setSavingEdit(false);
    }
  }

  async function resetEdit() {
    if (!question) return;
    setSavingEdit(true);
    setError(null);
    try {
      const data = await api<{ quiz: PublicQuizAttempt | null }>("/api/cards", {
        method: "DELETE",
        body: JSON.stringify({ key: question.key }),
      });
      if (data.quiz) setAttempt(data.quiz);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset the card");
    } finally {
      setSavingEdit(false);
    }
  }

  const fieldClass =
    "mt-1 w-full rounded-xl border border-[var(--line)] bg-white/80 px-3 py-2 text-[16px] leading-snug text-stone-800 outline-none transition focus:border-[var(--accent)]/50 sm:text-[13.5px]";

  return (
    <section
      ref={sectionRef}
      data-gate={phase === "summary" ? "false" : "true"}
      data-testid="quiz-gate"
      className="gate-card rise-in overflow-hidden rounded-2xl"
    >
      <div className="flex items-center gap-2 border-b border-[var(--accent)]/15 bg-[var(--accent)]/[0.06] px-4 py-2.5 sm:px-5">
        <LockIcon className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-ink)]">Action potential · feed locked</span>
        <span className="ml-auto text-[11px] font-medium text-[var(--accent-ink)]/65">
          {attempt ? `${total} ${total === 1 ? "card" : "cards"}` : "Open an idea first"}
        </span>
      </div>

      {phase === "closed" || phase === "starting" ? (
        <div className="px-4 py-5 sm:px-5">
          <h2 className="font-serif text-[20px] font-semibold tracking-tight text-stone-900">
            {!attempt ? "Action potential needs an idea" : answered > 0 ? "Action potential in progress" : "Action potential required"}
          </h2>
          <p className="mt-1.5 max-w-[46ch] text-[13.5px] leading-relaxed text-stone-500">
            {!attempt
              ? "This checkpoint needs a card to review. Open one of the ideas above, then start the action potential."
              : answered > 0
                ? `You already reviewed ${answered} of ${total}. Pick up where you left off.`
                : `Review ${total} flash ${total === 1 ? "card" : "cards"} from ideas you have seen. Recall the answer, reveal it, and rate how well you knew it. Any rating unlocks the feed.`}
          </p>
          {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}
          <button type="button" onClick={start} disabled={phase === "starting"} className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">
            {phase === "starting" ? "Starting…" : answered > 0 ? "Resume action potential" : "Start action potential"}
          </button>
        </div>
      ) : phase === "summary" && summary ? (
        <div className="px-4 py-5 sm:px-5">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent)]/10 text-[var(--accent-ink)]"><CheckIcon className="h-5 w-5" /></span>
            <div>
              <h2 className="font-serif text-[20px] font-semibold tracking-tight text-stone-900">Action potential complete</h2>
              <p className="mt-1 text-[13.5px] text-stone-500">{summary.score} of {summary.total} recalled. The feed is unlocked — keep going.</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[var(--line)] bg-white/60 px-3 py-2.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">Recalled</p><p className="mt-0.5 text-lg font-semibold tabular-nums text-stone-900">{summary.score}/{summary.total}</p></div>
            <div className="rounded-xl border border-[var(--line)] bg-white/60 px-3 py-2.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">XP</p><p className="mt-0.5 flex items-center gap-1 text-lg font-semibold tabular-nums text-stone-900"><BoltIcon className="h-4 w-4 text-[var(--accent)]" />+{summary.xpGained}</p></div>
            <div className="rounded-xl border border-[var(--line)] bg-white/60 px-3 py-2.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">Streak</p><p className="mt-0.5 flex items-center gap-1 text-lg font-semibold tabular-nums text-stone-900"><FlameIcon className="h-4 w-4 text-orange-500" />{summary.stats.streak}</p></div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-200">
            <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-700" style={{ width: `${Math.round((summary.score / Math.max(1, summary.total)) * 100)}%` }} />
          </div>
          <button type="button" onClick={() => onContinue(sectionRef.current)} className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)]">Continue reading</button>
        </div>
      ) : (
        <div ref={contentRef} className="px-4 py-4 sm:px-5">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              {(attempt?.questions ?? []).map((item, dotIndex) => (
                <span key={item.key} className={`h-1.5 rounded-full transition-all ${dotIndex < index ? "w-4 bg-[var(--accent)]" : dotIndex === index ? "w-6 bg-[var(--accent)]/45" : "w-2 bg-stone-200"}`} />
              ))}
            </div>
            <span className="ml-auto text-[11px] font-medium tabular-nums text-stone-400">{Math.min(index + 1, total)} / {total}</span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-stone-400">{question?.noteTitle}</p>
            {question && originLabel(question) && (
              <span className="rounded-full border border-[var(--line)] bg-white/70 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{originLabel(question)}</span>
            )}
            {question?.edited && (
              <span className="rounded-full border border-[var(--accent)]/20 bg-[var(--accent)]/[0.06] px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--accent-ink)]">Edited</span>
            )}
          </div>

          {editing && question ? (
            <form onSubmit={saveEdit} className="rise-in mt-2" data-testid="card-editor">
              <label className="block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-stone-500">
                Concept
                <textarea value={draftFront} onChange={(event) => setDraftFront(event.target.value)} rows={2} className={fieldClass} />
              </label>
              <label className="mt-2 block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-stone-500">
                Explanation
                <textarea value={draftBack} onChange={(event) => setDraftBack(event.target.value)} rows={5} className={fieldClass} />
              </label>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="submit" disabled={savingEdit} className="inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)] disabled:opacity-60">
                  {savingEdit ? "Saving…" : "Save card"}
                </button>
                <button type="button" onClick={() => setEditing(false)} disabled={savingEdit} className="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--line)] bg-white/60 px-3.5 text-[12.5px] font-medium text-stone-600 transition hover:text-stone-900">
                  Cancel
                </button>
                {question.edited && (
                  <button type="button" onClick={() => void resetEdit()} disabled={savingEdit} className="ml-auto text-[12px] font-medium text-stone-500 underline-offset-2 transition hover:text-stone-800 hover:underline">
                    Restore original
                  </button>
                )}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-stone-400">Your wording is kept in Dendrite, not the vault, so Hermes never overwrites it. Review history is unchanged.</p>
            </form>
          ) : (
            <>
              <h2 className="mt-1 whitespace-pre-line font-serif text-[19px] font-semibold leading-snug text-stone-900" data-testid="card-front">{question?.front}</h2>

              {!revealed ? (
                <button type="button" onClick={reveal} className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-xl border border-[var(--accent)]/30 bg-white/70 text-[13.5px] font-semibold text-[var(--accent-ink)] transition hover:border-[var(--accent)]/55 hover:bg-[var(--accent)]/[0.05]">
                  Show answer
                </button>
              ) : (
                <div className="rise-in">
                  <div className="mt-3 border-t border-dashed border-[var(--line)] pt-3">
                    <p className="whitespace-pre-line text-[14px] leading-relaxed text-stone-700" data-testid="card-back">{question?.back}</p>
                  </div>
                  <p className="mt-4 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-stone-400">How well did you recall it?</p>
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5" role="group" aria-label="Rate your recall">
                    {RATINGS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        disabled={rating}
                        onClick={() => void rate(option.value)}
                        className={`rating-button flex flex-col items-center justify-center rounded-xl border px-1 py-2 text-[12.5px] font-semibold transition disabled:opacity-60 ${option.className}`}
                      >
                        <span>{option.label}</span>
                        {question?.intervals && <span className="mt-0.5 text-[10.5px] font-medium tabular-nums opacity-70">{question.intervals[option.interval]}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}
          {!editing && <HighlightBar text={selectedText} saving={saving} onSave={save} onClear={clear} />}
          <div className="mt-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10.5px] text-stone-400"><LockIcon className="h-3 w-3" /> Feed locked until you finish</span>
            {!editing && question && (
              <button type="button" onClick={openEditor} className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium text-stone-500 transition hover:bg-white/70 hover:text-stone-800">
                <PencilIcon className="h-3.5 w-3.5" /> Edit card
              </button>
            )}
          </div>
          {(phase === "finishing" || rating) && <p className="pulse-soft mt-2 text-[11.5px] text-[var(--accent-ink)]">Saving your review…</p>}
          <HighlightNotice notice={notice} />
          {stats && <span className="sr-only" aria-live="polite">Level {stats.level}, {stats.xp} XP, {stats.streak} day streak</span>}
        </div>
      )}
    </section>
  );
}
