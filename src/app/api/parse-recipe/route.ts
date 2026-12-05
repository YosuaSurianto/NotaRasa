import { handleParseRecipe } from '../../../lib/ai/recipeService';
import { aiLimiter } from '../../../lib/ai/sharedLimiter';

/**
 * Batas waktu fungsi Vercel (detik). Rantai model dibatasi anggaran 40 dtk di provider.ts,
 * sisanya untuk membaca upload. Jangan menambah `export const runtime`: tidak didukung
 * saat Cache Components aktif.
 */
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  return handleParseRecipe(request, { limiter: aiLimiter });
}
