import { describe, expect, test } from "bun:test";

import {
  attemptLimitLabel,
  attemptsRemaining,
  bestAttempt,
  feedbackFor,
  gradeQuiz,
  normalizeAnswers,
  parseStoredAnswers,
  type QuizQuestionDef,
  questionProblem,
  quizProblem,
  revealAnswers,
  scorePercent,
  toPublicQuestions,
} from "./quiz";

function question(
  id: string,
  correct: string[],
  options = ["a", "b", "c", "d"],
  allowMultiple = correct.length > 1,
  sortOrder = 0,
): QuizQuestionDef {
  return {
    id,
    prompt: `Question ${id}`,
    explanation: `Because ${id}`,
    allowMultiple,
    sortOrder,
    options: options.map((option, index) => ({
      id: `${id}-${option}`,
      text: option.toUpperCase(),
      correct: correct.includes(option),
      sortOrder: index,
    })),
  };
}

const single = question("s", ["b"]);
const multi = question("m", ["a", "c"], ["a", "b", "c", "d"], true, 1);

describe("gradeQuiz", () => {
  test("single answer: right only with the correct option", () => {
    expect(gradeQuiz([single], { s: ["s-b"] }, 80).results[0].correct).toBe(true);
    expect(gradeQuiz([single], { s: ["s-a"] }, 80).results[0].correct).toBe(false);
    expect(gradeQuiz([single], {}, 80).results[0].correct).toBe(false);
  });

  test("multiple answers: exactly the correct set, no partial credit", () => {
    const grade = (chosen: string[]) =>
      gradeQuiz([multi], { m: chosen.map((x) => `m-${x}`) }, 80).results[0].correct;
    expect(grade(["a", "c"])).toBe(true);
    expect(grade(["c", "a"])).toBe(true);
    expect(grade(["a"])).toBe(false); // partial
    expect(grade(["a", "b", "c"])).toBe(false); // extra wrong one
    expect(grade(["a", "b", "c", "d"])).toBe(false); // everything
    expect(grade([])).toBe(false);
  });

  test("score is the share of questions right, rounded, and passes at the pass mark", () => {
    const three = [question("1", ["a"]), question("2", ["a"]), question("3", ["a"])];
    const twoOfThree = gradeQuiz(three, { 1: ["1-a"], 2: ["2-a"], 3: ["3-b"] }, 67);
    expect(twoOfThree.scorePercent).toBe(67); // 66.67 rounds up
    expect(twoOfThree.correctCount).toBe(2);
    expect(twoOfThree.passed).toBe(true);
    expect(gradeQuiz(three, { 1: ["1-a"] }, 34).scorePercent).toBe(33);
    expect(gradeQuiz(three, { 1: ["1-a"], 2: ["2-a"], 3: ["3-b"] }, 68).passed).toBe(false);
    expect(scorePercent(1, 8)).toBe(13); // 12.5 rounds up
    expect(scorePercent(0, 0)).toBe(0);
  });

  test("a quiz with no questions never passes", () => {
    expect(gradeQuiz([], {}, 1)).toMatchObject({ scorePercent: 0, passed: false });
  });

  test("results follow the question order and carry the explanation", () => {
    const grade = gradeQuiz([multi, single], { s: ["s-b"] }, 50);
    expect(grade.results.map((r) => r.questionId)).toEqual(["s", "m"]);
    expect(grade.results[0]).toMatchObject({
      correctOptionIds: ["s-b"],
      explanation: "Because s",
    });
  });
});

describe("normalizeAnswers", () => {
  test("keeps only the question's own options, once each", () => {
    expect(
      normalizeAnswers([multi, single], {
        m: ["m-a", "m-a", "s-b", "nope"],
        s: ["s-b"],
        unknown: ["x"],
      }),
    ).toEqual({ m: ["m-a"], s: ["s-b"] });
  });

  test("several answers to a single-answer question count as none", () => {
    expect(normalizeAnswers([single], { s: ["s-a", "s-b"] })).toEqual({});
    expect(gradeQuiz([single], normalizeAnswers([single], { s: ["s-a", "s-b"] }), 50).passed).toBe(
      false,
    );
  });
});

describe("what the learner sees", () => {
  test("public questions carry no correct flags or explanations", () => {
    const shown = toPublicQuestions([multi, single]);
    expect(shown.map((q) => q.id)).toEqual(["s", "m"]);
    const json = JSON.stringify(shown);
    expect(json).not.toContain("correct");
    expect(json).not.toContain("Because");
  });

  test("correct options are revealed after a pass or the last attempt only", () => {
    expect(revealAnswers({ passedEver: false, maxAttempts: null, attemptsUsed: 5 })).toBe(false);
    expect(revealAnswers({ passedEver: false, maxAttempts: 3, attemptsUsed: 2 })).toBe(false);
    expect(revealAnswers({ passedEver: false, maxAttempts: 3, attemptsUsed: 3 })).toBe(true);
    expect(revealAnswers({ passedEver: true, maxAttempts: null, attemptsUsed: 1 })).toBe(true);
    const grade = gradeQuiz([single], {}, 80);
    expect(feedbackFor(grade, false)[0].correctOptionIds).toBeNull();
    expect(feedbackFor(grade, false)[0].explanation).toBe("Because s");
    expect(feedbackFor(grade, true)[0].correctOptionIds).toEqual(["s-b"]);
  });
});

describe("attempts", () => {
  test("remaining attempts, unlimited as null", () => {
    expect(attemptsRemaining(null, 10)).toBeNull();
    expect(attemptsRemaining(3, 1)).toBe(2);
    expect(attemptsRemaining(3, 5)).toBe(0);
    expect(attemptLimitLabel(null)).toBe("Unlimited attempts");
    expect(attemptLimitLabel(1)).toBe("1 attempt");
  });

  test("best attempt: highest score, earliest on a tie", () => {
    const at = (s: number, d: number) => ({ scorePercent: s, createdAt: new Date(d) });
    expect(bestAttempt([])).toBeNull();
    expect(bestAttempt([at(60, 1), at(90, 2), at(90, 3), at(40, 4)])).toEqual(at(90, 2));
  });

  test("stored answers are read defensively", () => {
    expect(parseStoredAnswers(null)).toEqual({});
    expect(parseStoredAnswers([1])).toEqual({});
    expect(parseStoredAnswers({ q: ["a", 1], r: "x" })).toEqual({ q: ["a"] });
  });
});

describe("editor validation", () => {
  const ok = {
    prompt: "Who chairs the meeting?",
    allowMultiple: false,
    options: [
      { text: "President", correct: true },
      { text: "Treasurer", correct: false },
    ],
  };

  test("a valid question passes", () => {
    expect(questionProblem(ok)).toBeNull();
    expect(quizProblem([ok])).toBeNull();
  });

  test("needs a prompt, two filled options and a correct one", () => {
    expect(questionProblem({ ...ok, prompt: " " })).toBe("Write the question.");
    expect(questionProblem({ ...ok, options: ok.options.slice(0, 1) })).toContain("two options");
    expect(questionProblem({ ...ok, options: [ok.options[0], { text: "", correct: false }] })).toBe(
      "Fill in every option.",
    );
    expect(
      questionProblem({ ...ok, options: ok.options.map((o) => ({ ...o, correct: false })) }),
    ).toBe("Mark the correct option.");
  });

  test("single answer needs exactly one correct; multiple allows several", () => {
    const two = ok.options.map((o) => ({ ...o, correct: true }));
    expect(questionProblem({ ...ok, options: two })).toContain("exactly one correct");
    expect(questionProblem({ ...ok, allowMultiple: true, options: two })).toBeNull();
  });

  test("a quiz needs at least one question, and says which one is wrong", () => {
    expect(quizProblem([])).toContain("at least one question");
    expect(quizProblem([ok, { ...ok, prompt: "" }])).toBe("Question 2: Write the question.");
  });
});
