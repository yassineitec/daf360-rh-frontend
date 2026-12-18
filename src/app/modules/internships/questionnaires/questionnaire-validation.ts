import { AnswerPayload, Question } from '../internship.model';

/** Same bound as QuestionnaireRules.TEXT_MAX (rh-service). */
export const ANSWER_TEXT_MAX = 2000;

export interface AnswerDraft { questionId: number; text: string | null; number: number | null; }

export function emptyAnswers(questions: Question[]): AnswerDraft[] {
  return questions.map(q => ({ questionId: q.id, text: null, number: null }));
}

function isText(q: Question): boolean { return q.kind === 'TEXT' || q.kind === 'CHOICE'; }

function filled(q: Question, a: AnswerDraft | undefined): boolean {
  if (!a) return false;
  return isText(q) ? !!a.text?.trim() : a.number !== null && a.number !== undefined;
}

/** Labels of the required questions left unanswered — same rule as QuestionnaireRules.java. */
export function missingRequired(questions: Question[], answers: AnswerDraft[]): string[] {
  const byId = new Map(answers.map(a => [a.questionId, a]));
  return questions.filter(q => q.required && !filled(q, byId.get(q.id))).map(q => q.label);
}

/** Answers to send: texts trimmed, empty answers dropped. */
export function toPayload(questions: Question[], answers: AnswerDraft[]): AnswerPayload[] {
  const byId = new Map(answers.map(a => [a.questionId, a]));
  return questions.filter(q => filled(q, byId.get(q.id))).map(q => {
    const a = byId.get(q.id)!;
    return isText(q)
      ? { questionId: q.id, text: a.text!.trim(), number: null }
      : { questionId: q.id, text: null, number: a.number };
  });
}
