import { describe, expect, it } from 'vitest';
import { buildMonthDays, buildYear, daysOfMonth, meetingRoomRate, parseMeetingRooms, totalsOf, type MonthInput } from '../src/lib/activityReport';

const snap = (business_date: string, occ: number, avail = 120, oos = 0) => ({ business_date, rooms_available: avail, rooms_occupied: occ, total_room_revenue: occ * 100000, rooms_out_of_order: oos });
const base = (over: Partial<MonthInput> = {}): MonthInput => ({
  month: '2026-11', today: '2026-11-10', vatRate: 0.2,
  snapshots: [snap('2026-11-01', 54), snap('2026-11-02', 60), snap('2026-11-03', 72, 120, 3)],
  reservations: [
    { arrival_date: '2026-11-01', departure_date: '2026-11-03', status: 'checked_out' },
    { arrival_date: '2026-11-01', departure_date: '2026-11-02', status: 'confirmed' },
    { arrival_date: '2026-11-01', departure_date: '2026-11-04', status: 'tentative' },
    { arrival_date: '2026-11-01', departure_date: '2026-11-02', status: 'no_show' },
    { arrival_date: '2026-11-02', departure_date: '2026-11-04', status: 'cancelled', cancellation_reason: 'Client malade' },
    { arrival_date: '2026-11-02', departure_date: '2026-11-04', status: 'cancelled', cancellation_reason: 'Doublon : remplacé par les lignes par chambre' },
    { arrival_date: '2026-10-30', departure_date: '2026-11-02', status: 'checked_out' },
  ],
  invoices: [{ invoice_date: '2026-11-01', amount_ttc: 120000 }, { invoice_date: '2026-11-01', amount_ttc: 60000 }, { invoice_date: '2026-11-20', amount_ttc: 999 }],
  notes: { '2026-11-02': { sdr: 'BAOBAB  / Vanilla', complaints: 'Eau chaude', evictions: 1, works: 3, rateRequests: 5 }, '2026-11-04': { sdr: 'Baobab' } },
  ...over,
});

describe('salles de réunion', () => {
  it('reconnaît les noms saisis de plusieurs façons, sans doublon', () => {
    expect(parseMeetingRooms('BAOBAB  / Vanilla ')).toEqual(['BAOBAB', 'VANILLA']);
    expect(parseMeetingRooms('baobab, vanilla; baobab')).toEqual(['BAOBAB', 'VANILLA']);
    expect(parseMeetingRooms('Baobab et Vanilla')).toEqual(['BAOBAB', 'VANILLA']);
    expect(parseMeetingRooms('  ')).toEqual([]);
    expect(parseMeetingRooms(null)).toEqual([]);
  });
  it('taux = salles saisies / 2 : 50 % pour une salle, 100 % pour deux, rien si rien n’est saisi', () => {
    expect(meetingRoomRate(['BAOBAB'])).toBe(50);
    expect(meetingRoomRate(['BAOBAB', 'VANILLA'])).toBe(100);
    expect(meetingRoomRate(['A', 'B', 'C'])).toBe(100);
    expect(meetingRoomRate([])).toBeNull();
  });
});

describe('rapport d’activité du mois', () => {
  const days = buildMonthDays(base());
  const d = (date: string) => days.find((x) => x.date === date)!;

  it('une ligne par jour du mois', () => {
    expect(days).toHaveLength(30);
    expect(daysOfMonth('2026-02')).toHaveLength(28);
    expect(days[0].date).toBe('2026-11-01');
  });
  it('taux d’occupation du système, arrondi à deux décimales ; vide pour les jours futurs ou sans calcul', () => {
    expect(d('2026-11-01')).toMatchObject({ occupancy: 45, roomsOccupied: 54, roomsAvailable: 120 });
    expect(d('2026-11-03')).toMatchObject({ occupancy: 60, outOfOrder: 3 });
    expect(d('2026-11-05').occupancy).toBeNull();      // passé sans calcul
    expect(d('2026-11-20').occupancy).toBeNull();      // futur
  });
  it('arrivées, départs, no-shows et annulations par date, sans compter les provisoires ni les doublons annulés à l’import', () => {
    expect(d('2026-11-01')).toMatchObject({ arrivals: 2, noShows: 1, cancellations: 0 });
    expect(d('2026-11-02')).toMatchObject({ arrivals: 0, cancellations: 1, departures: 1 });
    expect(d('2026-11-03').departures).toBe(1);
  });
  it('CA facturé par jour en TTC et en HT ; rien pour un jour futur', () => {
    expect(d('2026-11-01')).toMatchObject({ billedTtc: 180000, billedHt: 150000 });
    expect(d('2026-11-20').billedTtc).toBe(0);
  });
  it('rubriques saisies : salles, travaux, flux, réclamations ; taux des salles calculé', () => {
    expect(d('2026-11-02')).toMatchObject({ sdrNames: ['BAOBAB', 'VANILLA'], sdrRate: 100 });
    expect(d('2026-11-02').notes).toMatchObject({ evictions: 1, works: 3, rateRequests: 5, complaints: 'Eau chaude' });
    expect(d('2026-11-04').sdrRate).toBe(50);
    expect(d('2026-11-06').notes.complaints).toBe('');
  });
  it('cumuls : occupation pondérée par les chambres-nuits, salles en moyenne des jours saisis', () => {
    const t = totalsOf(days);
    expect(t.days).toBe(3);
    expect(t.occupancy).toBeCloseTo(((54 + 60 + 72) / 360) * 100, 2);
    expect(t).toMatchObject({ arrivals: 2, noShows: 1, cancellations: 1, evictions: 1, works: 3, rateRequests: 5, complaints: 1, sdrDays: 2, sdrRate: 75 });
    expect(t.billedHt).toBe(150000);
  });
  it('un mois sans aucune donnée ne plante pas', () => {
    const t = totalsOf(buildMonthDays(base({ snapshots: [], reservations: [], invoices: [], notes: {} })));
    expect(t).toMatchObject({ days: 0, occupancy: null, arrivals: 0, sdrRate: null });
  });
});

describe('synthèse annuelle', () => {
  it('un mois par ligne, seulement les mois commencés, avec ADR / RevPAR / TRevPAR et les cumuls', () => {
    const y = buildYear({ year: '2026', today: '2026-11-10', vatRate: 0.2,
      snapshots: [snap('2026-10-15', 60), snap('2026-11-01', 54), snap('2026-11-02', 66)],
      reservations: [{ arrival_date: '2026-10-15', departure_date: '2026-10-16', status: 'checked_out' }, { arrival_date: '2026-11-01', departure_date: '2026-11-02', status: 'no_show' }],
      invoices: [{ invoice_date: '2026-10-15', amount_ttc: 240000 }, { invoice_date: '2026-11-01', amount_ttc: 120000 }], notes: {} });
    expect(y.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    const oct = y.months.find((m) => m.month === '2026-10')!;
    expect(oct).toMatchObject({ occupancy: 50, arrivals: 1, label: 'octobre 2026' });
    expect(oct.perf?.adr).toBe(100000);
    const nov = y.months.find((m) => m.month === '2026-11')!;
    expect(nov).toMatchObject({ noShows: 1, billedHt: 100000 });
    expect(y.total).toMatchObject({ arrivals: 1, noShows: 1, billedHt: 300000 });
  });
});
