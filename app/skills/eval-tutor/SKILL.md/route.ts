import { readFile } from "node:fs/promises";
import path from "node:path";

// Static raw markdown for the eval-tutor coach skill.
export const dynamic = "force-static";

export async function GET(): Promise<Response> {
  const skill = await readFile(path.join(process.cwd(), "content", "skills", "eval-tutor", "SKILL.md"), "utf8");
  return new Response(skill, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": 'inline; filename="SKILL.md"',
      "cache-control": "public, max-age=0, s-maxage=3600",
    },
  });
}
