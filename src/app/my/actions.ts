"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AIBusyError, makeQuestions, type Photo } from "@/lib/ai";
import { ExamName, OwnQuestionSchema, TopicName } from "@/lib/own";
import type { Question } from "@/lib/questions";
import { createClient } from "@/lib/supabase/server";

export interface OwnState {
  error?: string;
  message?: string;
  /** Where to go next when it worked. */
  go?: string;
}

const MAX_PHOTO_BYTES = 3_000_000;
const SAVE_FAILED = "Couldn't save. Please try again.";

const AIRequest = z.object({
  exam: ExamName,
  topic: TopicName,
  notes: z.string().trim().max(8000, "Your notes are too long (8,000 characters at most)."),
});

export async function makeWithAI(formData: FormData): Promise<OwnState> {
  const { supabase, user } = await signedIn();
  if (!user) return { error: "Sign in to make questions with AI." };
  if (formData.get("adult") !== "on") return { error: "The AI question maker is only for people aged 18 or older." };
  const parsed = AIRequest.safeParse({ exam: formData.get("exam"), topic: formData.get("topic"), notes: formData.get("notes") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { exam, topic, notes } = parsed.data;

  const file = formData.get("photo");
  let photo: Photo | undefined;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_PHOTO_BYTES) return { error: "That photo is too big. Try a smaller one." };
    const bytes = Buffer.from(await file.arrayBuffer());
    const mimeType = imageType(bytes);
    if (!mimeType) return { error: "That file isn't a photo ExamPal can read. Use a JPEG, PNG or WebP image." };
    photo = { data: bytes.toString("base64"), mimeType };
  }

  const { data: allowed, error: limitError } = await supabase.rpc("exampal_use_ai");
  if (limitError) {
    console.error("AI limit check failed", limitError);
    return { error: "The AI question maker isn't available right now. Please try again later." };
  }
  if (allowed === "user_limit") return { error: "You've used your 3 AI sets for today. Come back tomorrow, or practise the sets you have." };
  if (allowed !== "ok") return { error: "ExamPal has used all its free AI sets for today. Please try again tomorrow." };

  let questions: Question[];
  try {
    questions = await makeQuestions({ exam, topic, notes, photo });
  } catch (err) {
    console.error("AI question maker failed", err);
    return {
      error: err instanceof AIBusyError ? "The AI is busy right now. Please try again in a few minutes." : "The AI couldn't make questions this time. Please try again.",
    };
  }
  if (questions.length === 0) return { error: "None of the AI's questions passed our checks. Try a clearer topic, or add more notes." };

  const rows = questions.map(({ stem, options, answer, explanation }) => ({ exam, topic, stem, options, answer, explanation, source: "generated" }));
  const { error } = await supabase.from("exampal_own_questions").insert(rows);
  if (error) return { error: saveError(error) };
  revalidatePath("/my");
  return { go: `/practice?${new URLSearchParams({ mine: exam, topic })}` };
}

export async function addOwnQuestion(formData: FormData): Promise<OwnState> {
  const { supabase, user } = await signedIn();
  if (!user) return { error: "Sign in to add your own questions." };
  const parsed = OwnQuestionSchema.safeParse({
    exam: formData.get("exam"),
    topic: formData.get("topic"),
    stem: formData.get("stem"),
    options: formData.getAll("option"),
    answer: formData.get("answer") ?? undefined,
    explanation: formData.get("explanation"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const offered = formData.get("offer") === "on";
  const { error } = await supabase
    .from("exampal_own_questions")
    .insert({ ...parsed.data, source: "authored", status: offered ? "offered" : "private" });
  if (error) return { error: saveError(error) };
  revalidatePath("/my");
  return { message: offered ? "Saved. We'll check it before anyone else can see it." : "Saved. Only you can see it." };
}

export async function deleteOwnQuestion(formData: FormData) {
  const { supabase, user } = await signedIn();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!user || !id.success) return;
  const { error } = await supabase.from("exampal_own_questions").delete().eq("id", id.data);
  if (error) console.error("Delete question failed", error);
  revalidatePath("/my");
}

/** Offers a private question to the public library, or takes the offer back. */
export async function setOffered(formData: FormData) {
  const { supabase, user } = await signedIn();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!user || !id.success) return;
  const status = formData.get("offered") === "yes" ? "offered" : "private";
  const { error } = await supabase.from("exampal_own_questions").update({ status }).eq("id", id.data).eq("user_id", user.id);
  if (error) console.error("Offer question failed", error);
  revalidatePath("/my");
}

/** A reviewer's decision. The database refuses it from anyone who isn't in exampal_reviewers. */
export async function decideOffer(formData: FormData) {
  const { supabase, user } = await signedIn();
  const id = z.uuid().safeParse(formData.get("id"));
  const decision = z.enum(["approved", "rejected"]).safeParse(formData.get("decision"));
  if (!user || !id.success || !decision.success) return;
  const { error } = await supabase.from("exampal_own_questions").update({ status: decision.data }).eq("id", id.data).eq("status", "offered");
  if (error) console.error("Review decision failed", error);
  revalidatePath("/review");
}

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

function saveError(error: { message: string }): string {
  if (error.message.includes("question limit reached")) return "You've reached 500 saved questions. Delete some to add more.";
  console.error("Save question failed", error);
  return SAVE_FAILED;
}

/** The real image type from the file's first bytes, because the name and type sent by the browser can be wrong. */
function imageType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}
