"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { LETTERS } from "@/lib/questions";
import { addOwnQuestion, makeWithAI, type OwnState } from "./actions";

const input =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base font-normal outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 dark:border-zinc-700 dark:bg-zinc-900";
const label = "flex flex-col gap-1 text-sm font-medium";
const check = "flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300";
const button = "rounded-lg bg-emerald-700 px-4 py-3 font-medium text-white hover:bg-emerald-800 disabled:opacity-60";

/** Submits without React's automatic form reset, so an error never wipes what the student typed. */
function useSubmit(run: (formData: FormData) => Promise<OwnState>) {
  const router = useRouter();
  const [state, setState] = useState<OwnState>({});
  const [pending, start] = useTransition();
  // Until the page's code has loaded, the browser would submit the form itself and put the notes in the address bar.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    start(async () => {
      const result = await run(new FormData(form)).catch((): OwnState => ({ error: "Something went wrong. Check your connection and try again." }));
      setState(result);
      if (result.message) form.reset();
      if (result.go) router.push(result.go);
    });
  };
  return { state, pending, disabled: pending || !ready, onSubmit };
}

function Result({ state }: { state: OwnState }) {
  if (state.error) return <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>;
  if (state.message) return <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</p>;
  return null;
}

/** Phone photos are often 5 MB or more. Redrawing at 1600px makes them quick to send and drops the location stored inside. */
async function shrink(photo: File): Promise<Blob> {
  const image = await createImageBitmap(photo);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/jpeg", 0.85));
}

export function AIForm() {
  const { state, pending, disabled, onSubmit } = useSubmit(async (formData) => {
    const photo = formData.get("photo");
    if (photo instanceof File && photo.size > 0) {
      try {
        formData.set("photo", await shrink(photo), "photo.jpg");
      } catch {
        return { error: "This phone or browser can't open that photo. Try a JPEG or a screenshot." };
      }
    } else formData.delete("photo");
    return makeWithAI(formData);
  });
  return (
    <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
      <label className={label}>
        Exam or course
        <input name="exam" required minLength={2} maxLength={60} placeholder="e.g. WAEC Government, CHM 101" className={input} />
      </label>
      <label className={label}>
        Topic
        <input name="topic" required minLength={2} maxLength={64} placeholder="e.g. Federalism" className={input} />
      </label>
      <label className={label}>
        Your notes (optional)
        <textarea name="notes" rows={4} maxLength={8000} placeholder="Paste the notes you want to be tested on" className={input} />
      </label>
      <label className={label}>
        Photo of a page (optional)
        <input name="photo" type="file" accept="image/*" className={`${input} text-sm`} />
      </label>
      <label className={check}>
        <input name="adult" type="checkbox" required className="mt-0.5 size-4 accent-emerald-700" />
        <span>I&apos;m 18 or older.</span>
      </label>
      <p className="text-xs text-zinc-500">
        Your topic, notes and photo go to Google&apos;s Gemini AI, and Google may use them to improve its products. Don&apos;t send anything
        private.
      </p>
      <Result state={state} />
      <button disabled={disabled} className={button}>
        {pending ? "Writing and checking questions…" : "Make 10 questions"}
      </button>
      {pending && <p role="status" className="text-sm text-zinc-500">This can take up to a minute. Keep this page open.</p>}
    </form>
  );
}

export function AddForm() {
  const { state, pending, disabled, onSubmit } = useSubmit(addOwnQuestion);
  return (
    <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
      <label className={label}>
        Exam or course
        <input name="exam" required minLength={2} maxLength={60} className={input} />
      </label>
      <label className={label}>
        Topic
        <input name="topic" required minLength={2} maxLength={64} className={input} />
      </label>
      <label className={label}>
        Question
        <textarea name="stem" required rows={3} minLength={5} maxLength={1500} className={input} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Options (tick the correct one)</legend>
        {LETTERS.map((letter, i) => (
          <div key={letter} className="flex items-center gap-2">
            <input name="answer" type="radio" value={i} required aria-label={`${letter} is correct`} className="size-5 shrink-0 accent-emerald-700" />
            <input name="option" required maxLength={300} aria-label={`Option ${letter}`} placeholder={letter} className={input} />
          </div>
        ))}
      </fieldset>
      <label className={label}>
        Why is that the answer?
        <textarea name="explanation" required rows={2} minLength={10} maxLength={1000} className={input} />
      </label>
      <label className={check}>
        <input name="offer" type="checkbox" className="mt-0.5 size-4 accent-emerald-700" />
        <span>
          Offer it to the public library. I wrote it myself, and others may reuse it (CC BY 4.0). Your name isn&apos;t shown.
        </span>
      </label>
      <Result state={state} />
      <button disabled={disabled} className={button}>
        {pending ? "Saving…" : "Save question"}
      </button>
    </form>
  );
}
