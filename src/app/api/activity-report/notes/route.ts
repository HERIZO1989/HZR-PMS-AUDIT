import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getSessionFromRequest, hasPermission } from '@/lib/session';

const TEXT = { sdr: 'sdr', loyalRooms: 'loyal_rooms', directRooms: 'direct_rooms', complaints: 'complaints', handover: 'handover', techIssues: 'tech_issues' } as const;
const NUM = { evictions: 'evictions', works: 'works', rateRequests: 'rate_requests' } as const;

/** Enregistre les rubriques saisies pour un jour (uniquement les champs fournis ; une valeur vide efface le champ). */
export async function PUT(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session || !(hasPermission(session, 'reservations.manage') || hasPermission(session, 'finance.manage'))) {
    return NextResponse.json({ error: 'Permission "reservations.manage" ou "finance.manage" requise' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const date = typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
  if (!date) return NextResponse.json({ error: 'date (AAAA-MM-JJ) requise' }, { status: 400 });

  const patch: Record<string, string | number | null> = {};
  for (const [k, col] of Object.entries(TEXT)) if (k in body) patch[col] = typeof body[k] === 'string' && body[k].trim() ? body[k].trim().slice(0, 500) : null;
  for (const [k, col] of Object.entries(NUM)) {
    if (!(k in body)) continue;
    const v = body[k];
    if (v === null || v === '') { patch[col] = null; continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 9999) return NextResponse.json({ error: `${k} : nombre entier positif attendu` }, { status: 400 });
    patch[col] = n;
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'aucun champ à enregistrer' }, { status: 400 });

  const supabase = getSupabaseAdmin();
  const { data: existing } = await supabase.from('activity_notes').select('id').eq('hotel_id', session.hotelId).eq('note_date', date).maybeSingle();
  const { error } = existing
    ? await supabase.from('activity_notes').update({ ...patch, updated_by: session.staffUserId, updated_at: new Date().toISOString() }).eq('id', existing.id)
    : await supabase.from('activity_notes').insert({ ...patch, tenant_id: session.tenantId, hotel_id: session.hotelId, note_date: date, updated_by: session.staffUserId });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, date, saved: Object.keys(patch) });
}
