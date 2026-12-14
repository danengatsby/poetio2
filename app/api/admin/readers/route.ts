import { getPoemDb } from '@/db/binding';
import { listReaders, setReaderRole } from '@/db/reader-admin';
import { AppError, apiError, readJson, requireOwner, requireSafeMutation } from '@/lib/access';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: Request) {
  try {
    requireOwner(request);
    return Response.json(await listReaders(getPoemDb(), '', 0), { headers });
  } catch (error) {
    return apiError(error);
  }
}
// Keep email searches out of URLs and access logs.
export async function POST(request: Request) {
  try {
    requireSafeMutation(request);
    const filter = await readJson(request, 2048);
    if (typeof filter?.q !== 'string' || typeof filter.offset !== 'number') throw new AppError(400, 'Filtru nevalid.');
    return Response.json(await listReaders(getPoemDb(), filter.q, filter.offset), { headers });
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
