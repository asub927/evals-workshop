/**
 * The naive verifier the attempt page opens with. It treats every answered
 * attempt as a pass, which scores 4/11 against the public labels: it misses
 * wrong values, wrong provenance and a baited prompt, and fails the two
 * correct abstentions. The learner edits this function in the browser.
 */
export const STARTER_VERIFIER_CODE = `function verify(attempt) {
  // attempt.question  — prompt, kind, period, concept, and (for public attempts) label
  // attempt.answer    — status, value, unit, period, citation, statement, caveats
  // attempt.spans     — factual trace spans; no flaw name is ever written on a span

  // Naive start: any answered attempt passes.
  return attempt.answer.status === "answered";
}`;
