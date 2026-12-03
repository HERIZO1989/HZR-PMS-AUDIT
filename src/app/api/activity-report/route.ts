import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getSessionFromRequest, hasPermission } from '@/lib/session';
import { fetchAllPages } from '@/lib/dbPaging';
import { localDateHour } from '@/lib/autoCheckIn';
import { buildMonthDays, buildYear, daysOfMonth, emptyNotes, totalsOf, type DayNotes, type InvoiceDay, type ReservationLite } from '@/lib/activityReport';
import { monthWorkbook, yearWorkbook, type NoShowRow, type UnpaidRow } from '@/lib/activityWorkbook';
import { monthLabel } from '@/lib/monthlyReport';
import type { SnapshotLite } from '@/lib/performance';

type Supabase = ReturnType<typeof getSupabaseAdmin>;
type NoteRow = { note_date: string; sdr: string | null; loyal_rooms: string | null; direct_rooms: string | null; evictions: number | null; works: number | null; rate_requests: number | null; complaints: string | null; handover: string | null; tech_issues: string | null };
type ResFull = { id: string; confirmation_number: string; status: string; arrival_date: string; departure_date: string; total_amount: number; guests: { first_name: string | null; last_name: string | null } | { first_name: string | null; last_name: string | null }[] | null; rooms: { room_number: string } | { room_number: string }[] | null };

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
const guestName = (g: ResFull['guests']) => { const x = one(g); return [x?.first_name, x?.last_name].filter(Boolean).join(' ') || '—'; };
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const notesFromRows = (rows: NoteRow[]): Record<string, DayNotes> => Object.fromEntries(rows.map((r) => [r.note_date, {
  sdr: r.sdr ?? '', loyalRooms: r.loyal_rooms ?? '', directRooms: r.direct_rooms ?? '', evictions: r.evictions, works: r.works, rateRequests: r.rate_requests,
  complaints: r.complaints ?? '', handover: r.handover ?? '', techIssues: r.tech_issues ?? '' }]));
const NOTE_COLS = 'note_date, sdr, loyal_rooms, direct_rooms, evictions, works, rate_requests, complaints, handover, tech_issues';
const RES_COLS = 'id, arrival_date, departure_date, status, cancellation_reason';

async function reservationsAround(supabase: Supabase, hotelId: string, from: string, to: string): Promise<ReservationLite[]> {
  const [a, b] = await Promise.all([
    fetchAllPages<ReservationLite & { id: string }>((x, y) => supabase.from('reservations').select(RES_COLS).eq('hotel_id', hotelId).gte('arrival_date', from).lte('arrival_date', to).order('id').range(x, y)),
    fetchAllPages<ReservationLite & { id: string }>((x, y) => supabase.from('reservations').select(RES_COLS).eq('hotel_id', hotelId).gte('departure_date', from).lte('departure_date', to).order('id').range(x, y)),
  ]);
  const m = new Map<string, ReservationLite>();
  for (const r of [...a, ...b]) m.set(r.id, r);
  return [...m.values()];
}

async function lists(supabase: Supabase, hotelId: string, from: string, to: string) {
  const SEL = 'id, confirmation_number, status, arrival_date, departure_date, total_amount, guests ( first_name, last_name ), rooms ( room_number )';
  const [noShowRaw, departed] = await Promise.all([
    fetchAllPages<ResFull>((x, y) => supabase.from('reservations').select(SEL).eq('hotel_id', hotelId).eq('status', 'no_show').gte('arrival_date', from).lte('arrival_date', to).order('arrival_date').order('id').range(x, y)),
    fetchAllPages<ResFull>((x, y) => supabase.from('reservations').select(SEL).eq('hotel_id', hotelId).in('status', ['checked_in', 'checked_out']).gte('departure_date', from).lte('departure_date', to).order('departure_date').order('id').range(x, y)),
  ]);
  const balance = new Map<string, number>();
  for (const part of chunks(departed.map((r) => r.id), 100)) {
    const { data } = await supabase.from('folios').select('reservation_id, balance').eq('hotel_id', hotelId).neq('status', 'void').gt('balance', 0).in('reservation_id', part);
    for (const f of data ?? []) balance.set(f.reservation_id as string, (balance.get(f.reservation_id as string) ?? 0) + Number(f.balance));
  }
  const noShows: NoShowRow[] = noShowRaw.map((r) => ({ date: r.arrival_date, room: one(r.rooms)?.room_number ?? null, guest: guestName(r.guests), reference: r.confirmation_number, amount: Number(r.total_amount) }));
  const unpaid: UnpaidRow[] = departed.filter((r) => (balance.get(r.id) ?? 0) > 0).map((r) => ({ date: r.departure_date, room: one(r.rooms)?.room_number ?? null, guest: guestName(r.guests), balance: balance.get(r.id)! }));
  return { noShows, unpaid };
}

/** Rapport d'activite : ?period=day|month|year&date=AAAA-MM-JJ|AAAA-MM|AAAA ; &format=xlsx pour le classeur (mois ou annee). Lecture seule. */
export async function GET(req: NextRequest) {
  const hotelId = req.nextUrl.searchParams.get('hotelId');
  if (!hotelId) return NextResponse.json({ error: 'hotelId requis' }, { status: 400 });
  const session = await getSessionFromRequest(req);
  if (!session || session.hotelId !== hotelId) return NextResponse.json({ error: 'Accès refusé à cet hôtel' }, { status: 403 });
  if (!(hasPermission(session, 'reservations.manage') || hasPermission(session, 'finance.manage'))) return NextResponse.json({ error: 'Permission "reservations.manage" ou "finance.manage" requise' }, { status: 403 });

  const supabase = getSupabaseAdmin();
  const { data: hotel } = await supabase.from('hotels').select('name, vat_rate, timezone, currency_code').eq('id', hotelId).single();
  const today = localDateHour(new Date(), hotel?.timezone ?? 'UTC').date;
  const vatRate = Number(hotel?.vat_rate ?? 0);
  const period = req.nextUrl.searchParams.get('period') ?? 'month';
  const date = req.nextUrl.searchParams.get('date') ?? today;
  const xlsx = req.nextUrl.searchParams.get('format') === 'xlsx';
  const send = (buf: Buffer, name: string) => new NextResponse(new Uint8Array(buf), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"` } });

  try {
    if (period === 'year') {
      if (!/^\d{4}$/.test(date)) return NextResponse.json({ error: 'date attendue : AAAA' }, { status: 400 });
      const [snapshots, reservations, invoices, noteRows] = await Promise.all([
        fetchAllPages<SnapshotLite>((x, y) => supabase.from('kpi_daily_snapshots').select('business_date, rooms_available, rooms_occupied, total_room_revenue').eq('hotel_id', hotelId).gte('business_date', `${date}-01-01`).lte('business_date', `${date}-12-31`).order('business_date').range(x, y)),
        reservationsAround(supabase, hotelId, `${date}-01-01`, `${date}-12-31`),
        fetchAllPages<InvoiceDay>((x, y) => supabase.from('invoices').select('invoice_date, amount_ttc').eq('hotel_id', hotelId).neq('payment_status', 'reversed').gte('invoice_date', `${date}-01-01`).lte('invoice_date', `${date}-12-31`).order('invoice_date').order('id').range(x, y)),
        fetchAllPages<NoteRow>((x, y) => supabase.from('activity_notes').select(NOTE_COLS).eq('hotel_id', hotelId).gte('note_date', `${date}-01-01`).lte('note_date', `${date}-12-31`).order('note_date').range(x, y)),
      ]);
      const y = buildYear({ year: date, today, vatRate, snapshots, reservations, invoices, notes: notesFromRows(noteRows) });
      if (xlsx) return send(await yearWorkbook({ hotelName: hotel?.name ?? 'Hôtel', year: date, months: y.months, total: y.total, currency: hotel?.currency_code === 'MGA' ? 'Ar' : hotel?.currency_code ?? '' }), `rapport_activite_${date}.xlsx`);
      return NextResponse.json({ period, year: date, today, hotelName: hotel?.name, currencyCode: hotel?.currency_code, ...y });
    }

    const month = period === 'day' ? date.slice(0, 7) : date;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (period === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(date))) return NextResponse.json({ error: period === 'day' ? 'date attendue : AAAA-MM-JJ' : 'date attendue : AAAA-MM' }, { status: 400 });
    const days = daysOfMonth(month);
    const from = days[0], to = days[days.length - 1];
    const [snapshots, reservations, invoices, noteRows] = await Promise.all([
      fetchAllPages<SnapshotLite & { rooms_out_of_order: number }>((x, y) => supabase.from('kpi_daily_snapshots').select('business_date, rooms_available, rooms_occupied, rooms_out_of_order, total_room_revenue').eq('hotel_id', hotelId).gte('business_date', from).lte('business_date', to).order('business_date').range(x, y)),
      reservationsAround(supabase, hotelId, from, to),
      fetchAllPages<InvoiceDay>((x, y) => supabase.from('invoices').select('invoice_date, amount_ttc').eq('hotel_id', hotelId).neq('payment_status', 'reversed').gte('invoice_date', from).lte('invoice_date', to).order('invoice_date').order('id').range(x, y)),
      fetchAllPages<NoteRow>((x, y) => supabase.from('activity_notes').select(NOTE_COLS).eq('hotel_id', hotelId).gte('note_date', from).lte('note_date', to).order('note_date').range(x, y)),
    ]);
    const monthDays = buildMonthDays({ month, today, vatRate, snapshots, reservations, invoices, notes: notesFromRows(noteRows) });
    const totals = totalsOf(monthDays);
    const lastSnap = snapshots.reduce<string | null>((m, s) => (m === null || s.business_date > m ? s.business_date : m), null);

    if (xlsx) {
      const l = await lists(supabase, hotelId, from, to < today ? to : today);
      return send(await monthWorkbook({ hotelName: hotel?.name ?? 'Hôtel', label: monthLabel(month), days: monthDays, totals, noShows: l.noShows, unpaid: l.unpaid, asOf: lastSnap ?? today }), `rapport_activite_${month}.xlsx`);
    }
    if (period === 'day') {
      const l = await lists(supabase, hotelId, date, date);
      return NextResponse.json({ period, date, today, hotelName: hotel?.name, currencyCode: hotel?.currency_code, day: monthDays.find((d) => d.date === date) ?? null, lastSnapshot: lastSnap, ...l });
    }
    return NextResponse.json({ period, month, label: monthLabel(month), today, hotelName: hotel?.name, currencyCode: hotel?.currency_code, days: monthDays, totals, lastSnapshot: lastSnap, emptyNotes: emptyNotes() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erreur du rapport d’activité' }, { status: 500 });
  }
}
