// Rapport d'activite : une ligne par jour (taux d'occupation, salles de reunion, reservations, delogements, travaux, flux, reclamations,
// passation, problemes techniques), cumuls mensuels et annuels. Les rubriques inconnues du systeme viennent des saisies par jour.
import { computePerformance, type PerfRow, type SnapshotLite } from './performance';
import { monthLabel } from './monthlyReport';

/** Nombre de salles de reunion de l'hotel (Baobab, Vanilla) : le taux d'occupation des salles se calcule sur ce nombre. */
export const MEETING_ROOMS = 2;

export interface DayNotes {
  sdr: string; loyalRooms: string; directRooms: string;
  evictions: number | null; works: number | null; rateRequests: number | null;
  complaints: string; handover: string; techIssues: string;
}
export const emptyNotes = (): DayNotes => ({ sdr: '', loyalRooms: '', directRooms: '', evictions: null, works: null, rateRequests: null, complaints: '', handover: '', techIssues: '' });

export interface ReservationLite { arrival_date: string; departure_date: string; status: string; cancellation_reason?: string | null }
export interface InvoiceDay { invoice_date: string; amount_ttc: number }

export interface ActivityDay {
  date: string;
  occupancy: number | null;          // % (0-100), du moteur d'indicateurs ; null si aucun calcul pour ce jour
  roomsOccupied: number | null;
  roomsAvailable: number | null;
  outOfOrder: number | null;
  arrivals: number; departures: number; noShows: number; cancellations: number;
  billedTtc: number; billedHt: number;
  sdrNames: string[]; sdrRate: number | null;
  notes: DayNotes;
}

/** « Baobab / Vanilla », « BAOBAB, vanilla »… → noms uniques en majuscules. */
export function parseMeetingRooms(text: string | null | undefined): string[] {
  const names = String(text ?? '').split(/[\/,;+&]|\bet\b/i).map((s) => s.trim().toUpperCase()).filter(Boolean);
  return [...new Set(names)];
}
/** Taux d'occupation des salles : nombre de salles saisies sur le nombre de salles de l'hotel (plafonne a 100 %). Null si rien n'est saisi. */
export const meetingRoomRate = (names: string[]): number | null => (names.length === 0 ? null : Math.min(100, Math.round((names.length / MEETING_ROOMS) * 100)));

const pad = (n: number) => String(n).padStart(2, '0');
export const daysOfMonth = (ym: string): string[] => {
  const n = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
};

const ARRIVAL_STATUSES = new Set(['confirmed', 'checked_in', 'checked_out']);
const DEPARTURE_STATUSES = new Set(['checked_in', 'checked_out']);

export interface MonthInput {
  month: string; today: string; vatRate: number;
  snapshots: (SnapshotLite & { rooms_out_of_order?: number | null })[];
  reservations: ReservationLite[];
  invoices: InvoiceDay[];
  notes: Record<string, Partial<DayNotes>>;
}

/** Une ligne par jour du mois. Les jours futurs n'ont ni taux ni mouvement ; les doublons annules a l'import ne sont pas des annulations. */
export function buildMonthDays(input: MonthInput): ActivityDay[] {
  const snap = new Map(input.snapshots.map((s) => [s.business_date, s]));
  const vat = input.vatRate > 0 ? 1 + input.vatRate : 1;
  const count = (pred: (r: ReservationLite) => boolean) => {
    const m = new Map<string, number>();
    return { m, add: (d: string, r: ReservationLite) => { if (pred(r)) m.set(d, (m.get(d) ?? 0) + 1); } };
  };
  const arr = count((r) => ARRIVAL_STATUSES.has(r.status));
  const noShow = count((r) => r.status === 'no_show');
  const cancel = count((r) => r.status === 'cancelled' && !String(r.cancellation_reason ?? '').startsWith('Doublon'));
  const dep = count((r) => DEPARTURE_STATUSES.has(r.status));
  for (const r of input.reservations) { arr.add(r.arrival_date, r); noShow.add(r.arrival_date, r); cancel.add(r.arrival_date, r); dep.add(r.departure_date, r); }
  const ca = new Map<string, number>();
  for (const i of input.invoices) ca.set(i.invoice_date, (ca.get(i.invoice_date) ?? 0) + Number(i.amount_ttc));

  return daysOfMonth(input.month).map((date) => {
    const future = date > input.today;
    const s = snap.get(date);
    const n = { ...emptyNotes(), ...(input.notes[date] ?? {}) };
    const names = parseMeetingRooms(n.sdr);
    const billedTtc = future ? 0 : Math.round((ca.get(date) ?? 0) * 100) / 100;
    return {
      date,
      occupancy: !future && s && Number(s.rooms_available) > 0 ? Math.round((Number(s.rooms_occupied) / Number(s.rooms_available)) * 10000) / 100 : null,
      roomsOccupied: !future && s ? Number(s.rooms_occupied) : null,
      roomsAvailable: !future && s ? Number(s.rooms_available) : null,
      outOfOrder: !future && s ? Number(s.rooms_out_of_order ?? 0) : null,
      arrivals: future ? 0 : arr.m.get(date) ?? 0, departures: future ? 0 : dep.m.get(date) ?? 0,
      noShows: future ? 0 : noShow.m.get(date) ?? 0, cancellations: future ? 0 : cancel.m.get(date) ?? 0,
      billedTtc, billedHt: Math.round((billedTtc / vat) * 100) / 100,
      sdrNames: names, sdrRate: meetingRoomRate(names), notes: n,
    };
  });
}

export interface MonthTotals {
  days: number; occupancy: number | null; arrivals: number; departures: number; noShows: number; cancellations: number;
  billedHt: number; evictions: number; works: number; rateRequests: number; sdrDays: number; sdrRate: number | null; complaints: number;
}
/** Cumuls du mois : occupation = nuits occupees / chambres-nuits disponibles ; taux des salles = moyenne des jours saisis. */
export function totalsOf(days: ActivityDay[]): MonthTotals {
  const withSnap = days.filter((d) => d.roomsAvailable !== null && d.roomsAvailable > 0);
  const occ = withSnap.reduce((t, d) => t + (d.roomsOccupied ?? 0), 0);
  const avail = withSnap.reduce((t, d) => t + (d.roomsAvailable ?? 0), 0);
  const sdr = days.filter((d) => d.sdrRate !== null);
  return {
    days: withSnap.length, occupancy: avail > 0 ? Math.round((occ / avail) * 10000) / 100 : null,
    arrivals: days.reduce((t, d) => t + d.arrivals, 0), departures: days.reduce((t, d) => t + d.departures, 0),
    noShows: days.reduce((t, d) => t + d.noShows, 0), cancellations: days.reduce((t, d) => t + d.cancellations, 0),
    billedHt: Math.round(days.reduce((t, d) => t + d.billedHt, 0) * 100) / 100,
    evictions: days.reduce((t, d) => t + (d.notes.evictions ?? 0), 0), works: days.reduce((t, d) => t + (d.notes.works ?? 0), 0),
    rateRequests: days.reduce((t, d) => t + (d.notes.rateRequests ?? 0), 0),
    sdrDays: sdr.length, sdrRate: sdr.length ? Math.round((sdr.reduce((t, d) => t + (d.sdrRate ?? 0), 0) / sdr.length) * 100) / 100 : null,
    complaints: days.filter((d) => d.notes.complaints.trim() !== '').length,
  };
}

export interface YearMonthRow extends MonthTotals { month: string; label: string; perf: PerfRow | null }
export interface YearInput {
  year: string; today: string; vatRate: number; snapshots: SnapshotLite[]; reservations: ReservationLite[]; invoices: InvoiceDay[];
  notes: Record<string, Partial<DayNotes>>;
}
/** Synthese annuelle : un mois par ligne avec les indicateurs (ADR, RevPAR, TRevPAR) et les cumuls ; seuls les mois commences sont listes. */
export function buildYear(input: YearInput): { months: YearMonthRow[]; total: MonthTotals } {
  const perf = computePerformance({ snapshots: input.snapshots, invoices: input.invoices.map((i) => ({ invoice_date: i.invoice_date, amount_ttc: Number(i.amount_ttc) })), expenses: [], vatRate: input.vatRate }, input.year, input.today);
  const allDays: ActivityDay[] = [];
  const months: YearMonthRow[] = [];
  for (let m = 1; m <= 12; m++) {
    const ym = `${input.year}-${pad(m)}`;
    if (`${ym}-01` > input.today) break;
    const days = buildMonthDays({ month: ym, today: input.today, vatRate: input.vatRate, snapshots: input.snapshots.filter((s) => s.business_date.startsWith(ym)),
      reservations: input.reservations, invoices: input.invoices.filter((i) => i.invoice_date.startsWith(ym)), notes: input.notes });
    allDays.push(...days);
    months.push({ ...totalsOf(days), month: ym, label: monthLabel(ym), perf: perf.months.find((p) => p.month === ym) ?? null });
  }
  return { months, total: totalsOf(allDays) };
}
