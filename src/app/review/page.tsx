import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OWN_COLUMNS, type OwnRow } from "@/lib/own";
import { LETTERS } from "@/lib/questions";
import { createClient } from "@/lib/supabase/server";
import { decideOffer } from "../my/actions";

export const metadata: Metadata = { title: "Review questions · ExamPal", robots: { index: false } };

export default function ReviewPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl font-bold tracking-tight">Questions to review</h1>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Offers />
      </Suspense>
    </main>
  );
}

async function Offers() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();
  const { data: reviewer } = await supabase.from("exampal_reviewers").select("user_id").eq("user_id", user.id).maybeSingle();
  if (!reviewer) notFound();

  const { data, error } = await supabase
    .from("exampal_own_questions")
    .select(OWN_COLUMNS)
    .eq("status", "offered")
    .order("created_at")
    .limit(50);
  if (error) return <p role="alert">Couldn&apos;t load the questions: {error.message}</p>;
  const rows = data as unknown as OwnRow[];
  if (rows.length === 0) return <p className="text-zinc-600 dark:text-zinc-400">Nothing is waiting for review.</p>;

  return rows.map((q) => (
    <article key={q.id} className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <p className="text-xs text-zinc-500">
        {q.exam} · {q.topic} · {q.source === "generated" ? "Made by AI" : "Written by a student"}
      </p>
      <p className="mt-2 whitespace-pre-wrap">{q.stem}</p>
      <ol className="mt-3 flex flex-col gap-1">
        {q.options.map((o, i) => (
          <li key={i} className={i === q.answer ? "font-semibold text-emerald-700 dark:text-emerald-400" : ""}>
            {LETTERS[i]}. {o} {i === q.answer && "✓"}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{q.explanation}</p>
      <form action={decideOffer} className="mt-4 flex gap-2">
        <input type="hidden" name="id" value={q.id} />
        <button name="decision" value="approved" className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">
          Approve
        </button>
        <button name="decision" value="rejected" className="rounded-lg border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
          Reject
        </button>
      </form>
    </article>
  ));
}
