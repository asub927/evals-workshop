/**
 * Source for the browser Web Worker that executes a learner's verifier.
 * It is deliberately a plain string so the page can start it from a Blob URL
 * without bundler-specific worker support. Tests run the same source against
 * a fake `self`.
 *
 * Worker protocol:
 *   main → worker: { code: string, attempts: VerifierInput[] }
 *   worker → main: { results: Array<{ pass, reason } | { error }> } | { fatal: string }
 */
export const VERIFIER_WORKER_SOURCE = String.raw`
function verifierErrorText(error) {
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}

self.onmessage = function (event) {
  var data = (event && event.data) || {};
  var code = String(data.code || "");
  var attempts = Array.isArray(data.attempts) ? data.attempts : [];
  var verify;

  try {
    verify = new Function(code + "\n;return typeof verify === 'function' ? verify : null;")();
  } catch (error) {
    self.postMessage({ fatal: "Could not compile verifier: " + verifierErrorText(error) });
    return;
  }

  if (typeof verify !== "function") {
    self.postMessage({ fatal: "Define a function named verify(attempt)." });
    return;
  }

  var results = attempts.map(function (attempt) {
    try {
      var output = verify(attempt);
      if (typeof output === "boolean") {
        return { pass: output, reason: "" };
      }
      if (output && typeof output === "object" && typeof output.pass === "boolean") {
        return { pass: output.pass, reason: typeof output.reason === "string" ? output.reason : "" };
      }
      return { error: "verify() must return true/false or { pass, reason }" };
    } catch (error) {
      return { error: "verify() threw: " + verifierErrorText(error) };
    }
  });

  self.postMessage({ results: results });
};
`;

export interface VerifierWorkerReply {
  results?: Array<{ pass?: boolean; reason?: string; error?: string }>;
  fatal?: string;
}
