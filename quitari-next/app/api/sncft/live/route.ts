import { SNCFT_LIVE_URL } from '@/lib/server/sncft';
import { fetchUpstreamJson, jsonError, requireArray, UpstreamError } from '@/lib/server/upstream';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const data = requireArray(await fetchUpstreamJson(SNCFT_LIVE_URL));
    return Response.json(data, { headers: { 'Cache-Control': 's-maxage=20' } });
  } catch (err) {
    const message = err instanceof UpstreamError ? err.message : 'live data unavailable';
    return jsonError(502, message);
  }
}
