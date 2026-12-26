import { getPoemDb } from '@/db/binding';
import { titlePage } from '@/db/poem-collection';
import { apiError, AppError, readJson, requireSameOrigin } from '@/lib/access';
import { isSiteLanguage } from '@/lib/site-language';

export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const body = await readJson(request, 320000);
    const { language, query, offset, ids } = body ?? {};
    if (
      !isSiteLanguage(language) ||
      typeof query !== 'string' ||
      query.length > 240 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      (ids !== undefined &&
        (!Array.isArray(ids) || ids.length > 5000 || ids.some(id => typeof id !== 'string' || id.length > 64)))
    )
      throw new AppError(400, 'invalid');
    return Response.json(await titlePage(getPoemDb(), language, offset, query, ids), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return apiError(error);
  }
}
