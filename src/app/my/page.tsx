import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { countByExam, OWN_COLUMNS, type OwnRow } from "@/lib/own";
import { createClient } from "@/lib/supabase/server";
import { deleteOwnQuestion, setOffered } from "./actions";
import { AddForm, AIForm } from "./forms";

export const metadata: Metadata = { title: "My questions · ExamPal" };
export const maxDuration = 60; // the AI writes, then checks

const card = "rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950";
const small = "rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";
const STATUS = { private: "Only you can see this", offered: "Waiting for approval", approved: "In the public library", rejected: "Not added to the library" };

export default function MyQuestionsPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <div>
        <Link href="/" className="text-xl font-bold tracking-tight">
          Exam<span className="text-emerald-700 dark:text-emerald-400">Pal</span>
        </Link>
        <h1 className="mt-4 text-3xl font-bold tracking-tight">Make your own practice</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">For any exam or course. Your questions stay private unless you offer them to everyone.</p>
      </div>
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <MyQuestions />
      </Suspense>
    </main>
  );
}

async function MyQuestions() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return (
      <section className={card}>
        <p>Sign in to make questions with AI or add your own. It&apos;s free.</p>
        <Link href="/login" className="mt-3 inline-block rounded-lg bg-emerald-700 px-4 py-2.5 font-medium text-white hover:bg-emerald-800">
          Sign in
        </Link>
      </section>
    );
  }

  const { data, error } = await supabase
    .from("exampal_own_questions")
    .select(`${OWN_COLUMNS}, status`)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) console.error("Load own questions failed", error);
  const rows = (data ?? []) as unknown as (OwnRow & { status: keyof typeof STATUS })[];

  return (
    <>
      <section className={card}>
        <h2 className="text-lg font-semibold">Let AI make the questions</h2>
        <p className="text-sm text-zinc-500">Name a topic, paste notes or add a photo. 3 sets a day.</p>
        <AIForm />
      </section>

      <details className={card}>
        <summary className="cursor-pointer text-lg font-semibold">Add your own question</summary>
        <AddForm />
      </details>

      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">Couldn&apos;t load your questions. Please try again later.</p>}
      {countByExam(rows).map(({ exam, count }) => (
        <section key={exam} className={card}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{exam}</h2>
              <p className="text-sm text-zinc-500">{count === 1 ? "1 question" : `${count} questions`}</p>
            </div>
            <Link
              href={`/practice?${new URLSearchParams({ mine: exam })}`}
              className="shrink-0 rounded-lg bg-emerald-700 px-4 py-2.5 font-medium text-white hover:bg-emerald-800"
            >
              Practise
            </Link>
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-zinc-600 dark:text-zinc-400">Manage questions</summary>
            <ul className="mt-3 flex flex-col gap-4">
              {rows
                .filter((r) => r.exam === exam)
                .map((r) => (
                  <li key={r.id} className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <p className="line-clamp-3 text-sm">{r.stem}</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {r.topic} · {STATUS[r.status]}
                    </p>
                    <div className="mt-2 flex gap-2">
                      {(r.status === "private" || r.status === "offered") && (
                        <form action={setOffered}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="offered" value={r.status === "private" ? "yes" : "no"} />
                          <button className={small}>{r.status === "private" ? "Offer to everyone" : "Take back offer"}</button>
                        </form>
                      )}
                      <form action={deleteOwnQuestion}>
                        <input type="hidden" name="id" value={r.id} />
                        <button className={small}>Delete</button>
                      </form>
                    </div>
                  </li>
                ))}
            </ul>
          </details>
        </section>
      ))}
    </>
  );
}
