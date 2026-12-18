import { NextResponse } from "next/server";
import { z } from "zod";
import { findGoldenQuestion } from "../../../lib/ledger/golden";
import { gradeAnswer, toGradeResponse } from "../../../lib/ledger/grade";
import { LedgerAnswerSchema } from "../../../lib/ledger/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GradeRequestSchema = z
  .object({
    questionId: z.string().min(1).max(100),
    answer: LedgerAnswerSchema,
  })
  .strict();

/**
 * POST /api/grade — grade a candidate answer against the sealed golden label.
 * No model runs here; the response carries the verdict, never the label.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = GradeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_request",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  const question = await findGoldenQuestion(parsed.data.questionId);
  if (!question) {
    return NextResponse.json({ error: "unknown_question" }, { status: 404 });
  }

  return NextResponse.json(toGradeResponse(question, gradeAnswer(question, parsed.data.answer)), {
    headers: { "Cache-Control": "no-store" },
  });
}
