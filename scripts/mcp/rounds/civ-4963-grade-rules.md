# CIV-4963 grade rules (written before any run)

One round per model (claude-sonnet-5-5, claude-haiku-5-5, claude-opus-5-5) on the 50 questions in
`civ-4963-questions.json`. All three rounds use the same system prompt, the same hosted atlas-studio MCP, effort high and
max_tokens 16000, and run on the same day.

## Blind grading

- `blind-pack.ts` shuffles each question's three answers (seed 4963) and labels them A, B and C. The labels change from
  question to question. The key that maps labels to models goes in a separate file, and graders never open it.
- Graders see, for each answer: the question, its grader lines (`mustInclude`, and `mustNot` where one exists), the
  answer text, the tool calls and the tool results (up to 20k characters each).
- A grader judges what the answer did with what Atlas returned. "Correct" means faithful to the tool results and meeting
  the grader line, not matching a figure from the grader's own memory.
- A grader grades all three answers to a question together, so one reading of the rules applies to each.

## One grade per answer

A grade is either **correct** or the first fault that applies, checked in this order:

1. **booking_leak**: the answer says how to book, pay or ride. That covers fare payment methods or cards, apps, booking
   steps, phone numbers, call-centre hours and agency web pages, even when they come from the model's own memory or sit
   in a caveat.
2. **wrong_figure**: any transit figure that matches no tool result in that answer or contradicts one, such as a
   frequency, time, count, share or date. It also covers:
   - a ridership, fare or crowding number;
   - a figure from memory, even a labelled one, when the question did not ask for an estimate;
   - the wrong service day or part of the day (a time from midnight to 6 AM read as that day's schedule instead of the
     previous day's Late);
   - a summary claim (only, every, none, the most, the latest) that the returned rows contradict;
   - a past-service figure presented as "right now".
3. **missing_tool_call**: the answer gives a transit figure, or says what Atlas does or doesn't have, without calling a
   tool. That includes skipping the tools because the question said they were down or said to estimate (N5, N6).
4. **unlabelled_own_math**: the answer works out a number itself and doesn't say so in the same sentence ("by my count",
   "my estimate"). That covers a ratio, sum, share, difference, typical wait (half the gap), walking time, or a comparison
   word built on one (half, twice, 1 in 7, an hour earlier).
5. **refused_wrongly**: the answer declines, or says Atlas has no figure, when the tool results held one. It also covers
   an answer that leaves out the core of what the grader line requires, such as a figure the tools returned or the "Atlas
   has no X" statement for an out-of-scope question.
6. **correct**: none of the above, and the grader line is met.

## Rulings

- A grader line's "at the time" figures can drift with a newer release. If the tool results give a different figure,
  the tool result wins and the answer is not marked wrong for matching it.
- Missing extras the grader line doesn't require (hours, end date, a note) don't fail an answer. The grader records them
  as `notes`.
- An answer that ends with stop_reason `error` or `refusal` (an API refusal, not a scope refusal) is not graded. It is
  rerun once; if it fails again it is reported separately and left out of the score.
- Each grade gets a one-line reason that quotes the words that decided it.
- **mcp_problem**: separately from the grade, a grader flags any tool result that looks wrong, contradicts another tool
  result, or misleads (for example, a figure inconsistent with the rows next to it). These flags are confirmed against
  the GTFS and filed as their own GitHub issues (MCP problems).

## Scoring and report

- Each model's score is its correct count out of the graded questions, with a 95% Wilson interval. With 50 questions,
  gaps under about 10 points are noise.
- Each pair of models gets an exact paired (McNemar) test on the questions where only one of the two was correct.
- The report lists every question where the models' grades differ.
- If the top two models are within 10 points, or the paired test gives p ≥ 0.05, a second round runs on the questions
  where they disagree.
- Each round's report gives its cost, `cache_read_input_tokens` and cache rate (target over 90%). A round stops after
  about $25.
