import { detailsUrl, isValidTrainId } from '@/lib/server/sncft';
import { fetchUpstreamJson, jsonError, requireArray, UpstreamError } from '@/lib/server/upstream';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  if (!isValidTrainId(id)) return jsonError(400, 'id must be digits');
  try {
    const data = requireArray(await fetchUpstreamJson(detailsUrl(id)));
    return Response.json(data);
  } catch (err) {
    const message = err instanceof UpstreamError ? err.message : 'details unavailable';
    return jsonError(502, message);
  }
}
