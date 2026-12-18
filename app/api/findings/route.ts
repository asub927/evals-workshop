import { NextResponse } from "next/server";
import { getFindingsStore } from "../../../lib/ledger/findings";
import { FindingInputSchema } from "../../../lib/ledger/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/findings — record a defect (Postgres when DATABASE_URL is set, Vercel Blob when BLOB_READ_WRITE_TOKEN is, else local JSONL). */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = FindingInputSchema.safeParse(body);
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

  try {
    const finding = await getFindingsStore().add(parsed.data);
    return NextResponse.json({ finding }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("POST /api/findings failed", error);
    return NextResponse.json({ error: "findings_unavailable" }, { status: 503 });
  }
}

/** GET /api/findings?limit=20 — newest findings first. */
export async function GET(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("limit");
  let limit = 50;
  if (raw !== null) {
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      return NextResponse.json({ error: "invalid_limit", detail: "limit must be an integer from 1 to 100" }, { status: 400 });
    }
    limit = parsed;
  }

  try {
    const findings = await getFindingsStore().list(limit);
    return NextResponse.json({ findings }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("GET /api/findings failed", error);
    return NextResponse.json({ error: "findings_unavailable" }, { status: 503 });
  }
}
