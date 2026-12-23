import { z } from "zod";
import { optionsDiffer, type Question } from "./questions";

const line = (min: number, max: number, message: string) =>
  z.string().transform((s) => s.trim().replace(/\s+/g, " ")).pipe(z.string().min(min, message).max(max, message));

export const ExamName = line(2, 60, "Type the exam or course name (2 to 60 characters).");
export const TopicName = line(2, 64, "Type a topic (2 to 64 characters).");

/** A question a student typed in themselves. */
export const OwnQuestionSchema = z.object({
  exam: ExamName,
  topic: TopicName,
  stem: z.string().trim().min(5, "Type the question.").max(1500, "The question is too long (1,500 characters at most)."),
  options: z
    .array(z.string().trim().min(1, "Fill in all four options.").max(300, "Each option can have 300 characters at most."))
    .length(4, "Fill in all four options.")
    .refine(optionsDiffer, "The four options must all be different."),
  answer: z.coerce.number("Choose the correct option.").int().min(0, "Choose the correct option.").max(3),
  explanation: z
    .string()
    .trim()
    .min(10, "Explain why the answer is right (at least 10 characters).")
    .max(1000, "The explanation is too long (1,000 characters at most)."),
});

/** The columns the app reads, from exampal_own_questions or the public exampal_library view. */
export const OWN_COLUMNS = "id, exam, topic, stem, options, answer, explanation, source";
export interface OwnRow {
  id: string;
  exam: string;
  topic: string;
  stem: string;
  options: string[];
  answer: number;
  explanation: string;
  source: "authored" | "generated";
}

/** Shapes a database row like a bank question, so the practice screen can show it. */
export const ownToQuestion = ({ id, topic, stem, options, answer, explanation, source }: OwnRow): Question => ({
  id,
  subject: "own",
  topic,
  stem,
  options: options as Question["options"],
  answer,
  explanation,
  source,
});

/** How many questions each exam has, biggest first. */
export function countByExam(rows: { exam: string }[]): { exam: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { exam } of rows) counts.set(exam, (counts.get(exam) ?? 0) + 1);
  return [...counts].map(([exam, count]) => ({ exam, count })).sort((a, b) => b.count - a.count);
}
