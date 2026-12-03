import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildMonthDays, buildYear, totalsOf } from '../src/lib/activityReport';
import { monthWorkbook, yearWorkbook } from '../src/lib/activityWorkbook';

const snap = (business_date: string, occ: number) => ({ business_date, rooms_available: 120, rooms_occupied: occ, total_room_revenue: occ * 100000, rooms_out_of_order: 0 });
const days = buildMonthDays({
  month: '2026-11', today: '2026-11-03', vatRate: 0.2,
  snapshots: [snap('2026-11-01', 60), snap('2026-11-02', 72)],
  reservations: [{ arrival_date: '2026-11-01', departure_date: '2026-11-02', status: 'checked_out' }, { arrival_date: '2026-11-02', departure_date: '2026-11-03', status: 'no_show' }],
  invoices: [{ invoice_date: '2026-11-01', amount_ttc: 120000 }],
  notes: { '2026-11-02': { sdr: 'baobab / vanilla', complaints: 'Climatisation 204', evictions: 1, works: 2, rateRequests: 4, directRooms: '116-203' } },
});

describe('classeur mensuel (modèle RAP_ACT de l’hôtel)', () => {
  it('mêmes feuilles et mêmes colonnes que le modèle', async () => {
    const buf = await monthWorkbook({ hotelName: 'Hôtel Anjary', label: 'novembre 2026', days, totals: totalsOf(days), noShows: [{ date: '2026-11-02', room: null, guest: 'MARTIN Paul', reference: 'B1', amount: 100000 }], unpaid: [{ date: '2026-11-01', room: '104', guest: 'DURAND Anne', balance: 240000 }], asOf: '2026-11-02' });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['RAP_ACT', 'No show et non payées']);
    const ws = wb.getWorksheet('RAP_ACT')!;
    expect(ws.getRow(1).values).toEqual([undefined, 'Date', 'Taux % de CHB', 'Taux % de SDR', 'SDR', 'Résa clients fidèles', 'Résa direct', 'Délogements', 'Travaux', 'Flux clients / demandes de tarifs', 'Réclamations', 'Evaluation de passation', "Problème technique matériel d'exploitation"]);
    expect(ws.rowCount).toBeGreaterThanOrEqual(1 + 30 + 1);
  });
  it('valeurs du système et saisies du personnel au bon endroit, en vrais nombres', async () => {
    const buf = await monthWorkbook({ hotelName: 'H', label: 'novembre 2026', days, totals: totalsOf(days), noShows: [], unpaid: [], asOf: '2026-11-02' });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('RAP_ACT')!;
    const r1 = ws.getRow(2), r2 = ws.getRow(3), r5 = ws.getRow(6);
    expect((r1.getCell(1).value as Date).toISOString().slice(0, 10)).toBe('2026-11-01');
    expect(r1.getCell(2).value).toBe(50);
    expect(r2.getCell(2).value).toBe(60);
    expect(r2.getCell(3).value).toBe(100);
    expect(r2.getCell(4).value).toBe('Baobab / Vanilla');
    expect(r2.getCell(6).value).toBe('116-203');
    expect([r2.getCell(7).value, r2.getCell(8).value, r2.getCell(9).value]).toEqual([1, 2, 4]);
    expect(r2.getCell(10).value).toBe('Climatisation 204');
    expect(r5.getCell(2).value).toBeNull();                  // jour sans calcul : cellule vide, jamais un faux zéro
    const total = ws.getRow(32);
    expect(total.getCell(1).value).toBe('MOYENNE / TOTAL');
    expect(total.getCell(2).value).toBeCloseTo(((60 + 72) / 240) * 100, 2);
  });
  it('feuille « No show et non payées » : no-shows et départs non payés avec le solde', async () => {
    const buf = await monthWorkbook({ hotelName: 'H', label: 'novembre 2026', days, totals: totalsOf(days), noShows: [{ date: '2026-11-02', room: null, guest: 'MARTIN Paul', reference: 'B1', amount: 100000 }], unpaid: [{ date: '2026-11-01', room: '104', guest: 'DURAND Anne', balance: 240000 }], asOf: '2026-11-02' });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ns = wb.getWorksheet('No show et non payées')!;
    expect(ns.getRow(1).values).toEqual([undefined, 'Date', 'Chambres no show', 'Chambres non payées', 'Nom du client', 'Motifs']);
    expect([ns.getRow(2).getCell(2).value, ns.getRow(2).getCell(4).value]).toEqual(['B1', 'MARTIN Paul']);
    expect([ns.getRow(3).getCell(3).value, ns.getRow(3).getCell(4).value]).toEqual(['104', 'DURAND Anne']);
    expect(String(ns.getRow(3).getCell(5).value)).toContain('240 000');
  });
});

describe('classeur annuel', () => {
  it('une ligne par mois commencé et un total', async () => {
    const y = buildYear({ year: '2026', today: '2026-02-10', vatRate: 0.2, snapshots: [snap('2026-01-05', 60), snap('2026-02-03', 90)], reservations: [], invoices: [{ invoice_date: '2026-01-05', amount_ttc: 120000 }], notes: {} });
    const buf = await yearWorkbook({ hotelName: 'H', year: '2026', months: y.months, total: y.total, currency: 'Ar' });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.name).toBe('Synthèse 2026');
    expect(ws.getRow(2).getCell(1).value).toBe('janvier 2026');
    expect(ws.getRow(3).getCell(1).value).toBe('février 2026');
    expect(ws.getRow(4).getCell(1).value).toBe('TOTAL 2026');
    expect(ws.getRow(2).getCell(2).value).toBe(50);
  });
});
