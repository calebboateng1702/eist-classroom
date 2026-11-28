export type ImportedQuizOption = {
  text: string;
  isCorrect: boolean;
};

export type ImportedQuizQuestion = {
  prompt: string;
  type: "MULTIPLE_CHOICE" | "TRUE_FALSE" | "MULTIPLE_SELECT";
  points: number;
  timeLimitSeconds: number;
  options: ImportedQuizOption[];
};

export type QuizPdfParseResult = {
  questions: ImportedQuizQuestion[];
  skippedQuestionCount: number;
  unansweredQuestionCount: number;
};

type ParsedQuestion = {
  prompt: string[];
  options: ImportedQuizOption[];
};

const questionHeading = /^(?:(?:question|q)\s*)?(\d{1,3})\s*[.):\-]\s*(.+)$/i;
const optionLine = /^\s*(?:\(([a-h])\)|([a-h])\s*[.):])\s*(.*?)\s*$/i;
const correctMarker = /(?:\*|✓|✔|✅|☑|\[x\]|\(x\)|\[correct\]|\(correct\)|\bcorrect\b)\s*$/i;
const leadingCorrectMarker = /^(?:\*|✓|✔|✅|☑|\[x\]|\(x\))\s*/i;

export function parseQuizQuestionsFromText(text: string): QuizPdfParseResult {
  const parsed: ParsedQuestion[] = [];
  let current: ParsedQuestion | null = null;
  let activeOption: ImportedQuizOption | null = null;

  function finishQuestion() {
    if (current) parsed.push(current);
    current = null;
    activeOption = null;
  }

  for (const rawLine of text.replace(/\f/g, "\n").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const heading = line.match(questionHeading);
    if (heading) {
      finishQuestion();
      current = { prompt: [heading[2].trim()], options: [] };
      continue;
    }

    if (!current) continue;

    const markedBeforeLabel = leadingCorrectMarker.test(line);
    const optionLineText = markedBeforeLabel
      ? line.replace(leadingCorrectMarker, "")
      : line;
    const option = optionLineText.match(optionLine);
    if (option) {
      let optionText = option[3].trim();
      const markedBeforeText = leadingCorrectMarker.test(optionText);
      if (markedBeforeText) {
        optionText = optionText.replace(leadingCorrectMarker, "");
      }
      const markedAfterText = correctMarker.test(optionText);
      if (markedAfterText) optionText = optionText.replace(correctMarker, "").trim();

      activeOption = {
        text: optionText.replace(/\s+/g, " ").trim(),
        isCorrect: markedBeforeLabel || markedBeforeText || markedAfterText,
      };
      current.options.push(activeOption);
      continue;
    }

    if (activeOption) {
      activeOption.text = `${activeOption.text} ${line}`.trim();
    } else {
      current.prompt.push(line);
    }
  }
  finishQuestion();

  let skippedQuestionCount = 0;
  const questions: ImportedQuizQuestion[] = [];
  for (const item of parsed) {
    const prompt = item.prompt.join(" ").replace(/\s+/g, " ").trim();
    const options = item.options.filter(({ text }) => text.length > 0);
    if (prompt.length < 3 || options.length < 2 || options.length > 8) {
      skippedQuestionCount += 1;
      continue;
    }

    const correctCount = options.filter(({ isCorrect }) => isCorrect).length;
    const isTrueFalse =
      options.length === 2 &&
      options.some(({ text }) => /^true$/i.test(text)) &&
      options.some(({ text }) => /^false$/i.test(text));
    questions.push({
      prompt,
      type: isTrueFalse
        ? "TRUE_FALSE"
        : correctCount > 1
          ? "MULTIPLE_SELECT"
          : "MULTIPLE_CHOICE",
      points: 1,
      timeLimitSeconds: 60,
      options,
    });
  }

  const cappedQuestions = questions.slice(0, 30);
  return {
    questions: cappedQuestions,
    skippedQuestionCount: skippedQuestionCount + Math.max(0, questions.length - 30),
    unansweredQuestionCount: cappedQuestions.filter(
      ({ options }) => !options.some(({ isCorrect }) => isCorrect),
    ).length,
  };
}
