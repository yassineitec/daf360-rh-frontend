import { Question } from '../internship.model';
import { emptyAnswers, missingRequired, toPayload } from './questionnaire-validation';

const q = (id: number, kind: Question['kind'], required = true, label = `Q${id}`): Question =>
  ({ id, order: id, label, kind, choices: kind === 'CHOICE' ? ['A', 'B'] : [], required });

describe('questionnaire validation', () => {
  const questions = [q(1, 'TEXT'), q(2, 'RATING_1_5'), q(3, 'YES_NO'), q(4, 'CHOICE', false)];

  it('lists the unanswered required questions by label (blank text = empty)', () => {
    const answers = emptyAnswers(questions);
    answers[0].text = '   ';
    expect(missingRequired(questions, answers)).toEqual(['Q1', 'Q2', 'Q3']);
  });

  it('counts a « Non » (0) as an answer', () => {
    expect(missingRequired(questions, [
      { questionId: 1, text: 'ok', number: null },
      { questionId: 2, text: null, number: 4 },
      { questionId: 3, text: null, number: 0 },
    ])).toEqual([]);
  });

  it('trims texts and drops empty answers', () => {
    expect(toPayload(questions, [
      { questionId: 1, text: '  Très bien ', number: null },
      { questionId: 2, text: null, number: null },
      { questionId: 3, text: null, number: 1 },
      { questionId: 4, text: '', number: null },
    ])).toEqual([
      { questionId: 1, text: 'Très bien', number: null },
      { questionId: 3, text: null, number: 1 },
    ]);
  });

  it('has nothing to send nor to check without a questionnaire', () => {
    expect(toPayload([], [])).toEqual([]);
    expect(missingRequired([], [])).toEqual([]);
  });
});
