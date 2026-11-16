"use client";

import { useRef, useState } from "react";
import type { PublicQuizAttempt, Stats } from "@/lib/types";
import { postJson } from "./api";
import { HighlightBar, HighlightNotice, useHighlight } from "./Highlight";
import { BoltIcon, CheckIcon, FlameIcon, LockIcon, XIcon } from "./icons";

interface Feedback {
  correct: boolean;
  correctIndex: number;
  correctAnswer: string;
  explanation: string | null;
  xpGained: number;
}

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

function optionClass(index: number, selectedIndex: number | null, feedback: Feedback | null): string {
  const base = "option-button flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13.5px] leading-snug";
  if (!feedback) return `${base} border-stone-200 bg-white/70 text-stone-700 hover:border-[var(--accent)]/45 hover:bg-[var(--accent)]/[0.045]`;
  if (index === feedback.correctIndex) return `${base} border-emerald-300 bg-emerald-50 text-emerald-900`;
  if (index === selectedIndex && !feedback.correct) return `${base} border-red-300 bg-red-50 text-red-900`;
  return `${base} border-stone-200 bg-white/40 text-stone-400`;
}

export default function QuizCard({ quiz, onStats, onComplete, onContinue, stats }: QuizCardProps) {
  const [attempt, setAttempt] = useState<PublicQuizAttempt | null>(quiz);
  const [phase, setPhase] = useState<Phase>("closed");
  const [index, setIndex] = useState(quiz?.answeredCount ?? 0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  const questionStartedAt = useRef(Date.now());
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
      setSelectedIndex(null);
      setFeedback(null);
      clear();
      if (data.quiz.answeredCount >= data.quiz.total) {
        await finish(data.quiz);
        return;
      }
      setIndex(data.quiz.answeredCount);
      questionStartedAt.current = Date.now();
      setPhase("active");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the action potential");
      setPhase("closed");
    }
  }

  async function answer(optionIndex: number) {
    if (!attempt || !question || feedback || answering) return;
    setAnswering(true);
    setSelectedIndex(optionIndex);
    setError(null);
    try {
      const data = await postJson<Feedback & { stats: Stats; quiz: PublicQuizAttempt }>("/api/quiz/answer", {
        quizId: attempt.id,
        questionIndex: index,
        selectedIndex: optionIndex,
        elapsedMs: Date.now() - questionStartedAt.current,
      });
      setFeedback(data);
      setAttempt(data.quiz);
      onStats(data.stats);
    } catch (err) {
      setSelectedIndex(null);
      setError(err instanceof Error ? err.message : "Could not submit the answer");
    } finally {
      setAnswering(false);
    }
  }

  function next() {
    if (!attempt || !feedback) return;
    // A held selection belongs to the note of the question being left behind.
    clear();
    if (index + 1 < total) {
      setIndex(index + 1);
      setFeedback(null);
      setSelectedIndex(null);
      questionStartedAt.current = Date.now();
      return;
    }
    void finish(attempt);
  }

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
          {attempt ? `${total} ${total === 1 ? "question" : "questions"}` : "Open an idea first"}
        </span>
      </div>

      {phase === "closed" || phase === "starting" ? (
        <div className="px-4 py-5 sm:px-5">
          <h2 className="font-serif text-[20px] font-semibold tracking-tight text-stone-900">
            {!attempt ? "Action potential needs an idea" : answered > 0 ? "Action potential in progress" : "Action potential required"}
          </h2>
          <p className="mt-1.5 max-w-[46ch] text-[13.5px] leading-relaxed text-stone-500">
            {!attempt
              ? "This checkpoint needs a review question. Open one of the ideas above, then start the action potential."
              : answered > 0
                ? `You already answered ${answered} of ${total}. Pick up where you left off.`
                : `Answer ${total} quick multiple-choice questions drawn from ideas you have seen. Any score unlocks the feed.`}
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
              <p className="mt-1 text-[13.5px] text-stone-500">{summary.score} of {summary.total} correct. The feed is unlocked — keep going.</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[var(--line)] bg-white/60 px-3 py-2.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">Score</p><p className="mt-0.5 text-lg font-semibold tabular-nums text-stone-900">{summary.score}/{summary.total}</p></div>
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
          <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-stone-400">{question?.noteTitle}</p>
          <h2 className="mt-1 font-serif text-[17.5px] font-semibold leading-snug text-stone-900">{question?.prompt}</h2>
          <div className="mt-3 space-y-2">
            {question?.options.map((option, optionIndex) => (
              <button key={`${question.key}-${optionIndex}`} type="button" disabled={Boolean(feedback) || answering} onClick={() => answer(optionIndex)} className={optionClass(optionIndex, selectedIndex, feedback)}>
                <span className="mt-[1px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border border-current/30 text-[10px] font-semibold">{String.fromCharCode(65 + optionIndex)}</span>
                <span>{option}</span>
              </button>
            ))}
          </div>
          {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}
          {feedback && (
            <div className={`rise-in mt-3 rounded-xl border px-3 py-2.5 ${feedback.correct ? "border-emerald-200 bg-emerald-50/80" : "border-red-200 bg-red-50/80"}`}>
              <div className="flex items-center gap-1.5">
                {feedback.correct ? <CheckIcon className="h-3.5 w-3.5 text-emerald-700" /> : <XIcon className="h-3.5 w-3.5 text-red-600" />}
                <p className="text-[12px] font-semibold text-stone-800">{feedback.correct ? "Correct" : "Not quite"}{feedback.correct && feedback.xpGained > 0 && <span className="ml-2 font-medium text-[var(--accent-ink)]">+{feedback.xpGained} XP</span>}</p>
              </div>
              {!feedback.correct && <p className="mt-1 text-[12.5px] text-stone-700">Correct answer: <span className="font-medium">{feedback.correctAnswer}</span></p>}
              {feedback.explanation && <p className="mt-1 text-[12px] leading-relaxed text-stone-500">{feedback.explanation}</p>}
            </div>
          )}
          <HighlightBar text={selectedText} saving={saving} onSave={save} onClear={clear} />
          <div className="mt-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10.5px] text-stone-400"><LockIcon className="h-3 w-3" /> Feed locked until you finish</span>
            {feedback && <button type="button" onClick={next} className="ml-auto inline-flex h-9 items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-ink)]">{index + 1 < total ? "Next question" : "See results"}</button>}
          </div>
          {phase === "finishing" && <p className="pulse-soft mt-2 text-[11.5px] text-[var(--accent-ink)]">Saving your review…</p>}
          <HighlightNotice notice={notice} />
          {stats && <span className="sr-only" aria-live="polite">Level {stats.level}, {stats.xp} XP, {stats.streak} day streak</span>}
        </div>
      )}
    </section>
  );
}
