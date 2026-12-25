import { FIRST_PAGE, readPage } from "@/lib/owner/history";

export const maxDuration = 60;

/**
 * One page of AnomaPay's past on BNB Chain: every shop's payments, still locked. It is public data, the same for
 * everybody, and it never changes, so it is written once and then served from the cache.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const no = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (!/^\d{5,8}$/.test(page) || BigInt(page) < FIRST_PAGE) return no(404);
  try {
    const logs = await readPage(BigInt(page));
    if (!logs) return no(404);
    return Response.json(logs, { headers: { "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
  } catch {
    return no(503);
  }
}
