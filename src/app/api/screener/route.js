import { screen } from '@/lib/screener.mjs';

export async function GET(request) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const data = await screen(new URL(request.url).searchParams);
    if (!data) return Response.json({error: 'Pasar atau simbol tidak valid.'}, {status: 400, headers});
    if (data.expired) return Response.json({error: 'Periode telah berganti. Ulangi pemindaian.'}, {status: 409, headers});
    return Response.json(data, {headers});
  } catch {
    return Response.json({error: 'Daftar instrumen belum tersedia. Coba lagi nanti.'}, {status: 503, headers});
  }
}
