import { describe, expect, it } from "vitest";
import { countByExam, OwnQuestionSchema } from "./own";

const good = { exam: " CHM  101 ", topic: "Atoms", stem: "What is H?", options: ["Hydrogen", "Helium", "Iron", "Gold"], answer: "0", explanation: "H is hydrogen." };
const errorFor = (change: object) => OwnQuestionSchema.safeParse({ ...good, ...change }).error?.issues[0].message;

describe("a student's own question", () => {
  it("tidies the exam name and reads the answer from the form", () => {
    expect(OwnQuestionSchema.parse(good)).toMatchObject({ exam: "CHM 101", answer: 0 });
  });

  it("explains what is wrong", () => {
    expect(errorFor({ answer: undefined })).toBe("Choose the correct option.");
    expect(errorFor({ options: ["Iron", "iron ", "Gold", "Lead"] })).toBe("The four options must all be different.");
    expect(errorFor({ options: ["Iron", " ", "Gold", "Lead"] })).toBe("Fill in all four options.");
    expect(errorFor({ exam: null })).toBeDefined();
  });

  it("counts questions per exam, biggest first", () => {
    expect(countByExam([{ exam: "A" }, { exam: "B" }, { exam: "B" }])).toEqual([{ exam: "B", count: 2 }, { exam: "A", count: 1 }]);
  });
});
