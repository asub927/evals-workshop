import { buildPublicLab } from "@/lib/lab/build";

// Pure build-time route: the public lab is static JSON derived from public
// golden questions only. No held-out question or label can enter this response.
export const dynamic = "force-static";

export async function GET(): Promise<Response> {
  const lab = await buildPublicLab();
  return Response.json(lab, { headers: { "Cache-Control": "public, max-age=0, s-maxage=3600" } });
}
