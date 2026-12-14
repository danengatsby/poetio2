import { getPoemDb } from '@/db/binding';
import { listReaders, setReaderRole } from '@/db/reader-admin';
import { apiError, readJson, requireOwner, requireSafeMutation } from '@/lib/access';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: Request) {
  try {
    requireOwner(request);
    const params = new URL(request.url).searchParams;
    return Response.json(await listReaders(getPoemDb(), params.get('q') ?? '', Number(params.get('offset') ?? 0)), {
      headers,
    });
  } catch (error) {
    return apiError(error);
  }
}
export async function PUT(request: Request) {
  try {
    requireSafeMutation(request);
    await setReaderRole(getPoemDb(), await readJson(request, 1024));
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    return apiError(error);
  }
}
