// Classeurs Excel du rapport d'activite : mois (feuilles RAP_ACT et « No show et non payées », memes colonnes que le modele de l'hotel) et annee.
import ExcelJS from 'exceljs';
import type { ActivityDay, MonthTotals, YearMonthRow } from './activityReport';

export interface NoShowRow { date: string; room: string | null; guest: string; reference: string; amount: number }
export interface UnpaidRow { date: string; room: string | null; guest: string; balance: number }

const FONT = 'Arial Narrow';
const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E2F3' } };
const BORDER: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const title = (s: string) => s.toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

function styleHeader(row: ExcelJS.Row, size: number) {
  row.height = 38;
  row.eachCell((c) => { c.font = { name: FONT, size, bold: true }; c.fill = HEADER_FILL; c.border = BORDER; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
}
function styleBody(row: ExcelJS.Row, size: number, leftCols: number[] = []) {
  row.eachCell({ includeEmpty: true }, (c, col) => { c.font = { name: FONT, size }; c.border = BORDER; c.alignment = { horizontal: leftCols.includes(col) ? 'left' : 'center', vertical: 'middle', wrapText: true }; });
}

export async function monthWorkbook(o: { hotelName: string; label: string; days: ActivityDay[]; totals: MonthTotals; noShows: NoShowRow[]; unpaid: UnpaidRow[]; asOf: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PMS Audit'; wb.title = `Rapport d'activité - ${o.hotelName} - ${o.label}`;

  const ws = wb.addWorksheet('RAP_ACT');
  ws.columns = [{ width: 11 }, { width: 9 }, { width: 9 }, { width: 18 }, { width: 32 }, { width: 24 }, { width: 12 }, { width: 9 }, { width: 14 }, { width: 28 }, { width: 34 }, { width: 43 }];
  styleHeader(ws.addRow(['Date', 'Taux % de CHB', 'Taux % de SDR', 'SDR', 'Résa clients fidèles', 'Résa direct', 'Délogements', 'Travaux', 'Flux clients / demandes de tarifs', 'Réclamations', 'Evaluation de passation', "Problème technique matériel d'exploitation"]), 10);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const d of o.days) {
    const works = d.notes.works ?? (d.outOfOrder && d.outOfOrder > 0 ? d.outOfOrder : null);
    const r = ws.addRow([toDate(d.date), d.occupancy, d.sdrRate, d.sdrNames.map(title).join(' / ') || null, d.notes.loyalRooms || null, d.notes.directRooms || null,
      d.notes.evictions, works, d.notes.rateRequests, d.notes.complaints || null, d.notes.handover || null, d.notes.techIssues || null]);
    styleBody(r, 9, [4, 5, 6, 10, 11, 12]);
    r.getCell(1).numFmt = 'dd/mm/yyyy'; r.getCell(2).numFmt = '0.00'; r.getCell(3).numFmt = '0';
  }
  const t = o.totals;
  const tr = ws.addRow(['MOYENNE / TOTAL', t.occupancy, t.sdrRate, null, null, null, t.evictions || null, t.works || null, t.rateRequests || null, t.complaints ? `${t.complaints} jour(s)` : null, null, null]);
  styleBody(tr, 9, [4, 5, 6, 10, 11, 12]); tr.font = { name: FONT, size: 9, bold: true }; tr.getCell(1).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  tr.getCell(2).numFmt = '0.00'; tr.getCell(3).numFmt = '0.00';
  ws.addRow([]);
  const note = ws.addRow([`${o.hotelName} · ${o.label} · taux de chambres calculé par le système (nuits occupées ÷ chambres disponibles) au ${o.asOf.split('-').reverse().join('/')} ; salles, clients fidèles, réservations directes, délogements, travaux, flux, réclamations, passation et problèmes techniques : saisies du personnel.`]);
  note.getCell(1).font = { name: FONT, size: 8, italic: true };

  const ns = wb.addWorksheet('No show et non payées');
  ns.columns = [{ width: 11 }, { width: 18 }, { width: 18 }, { width: 34 }, { width: 44 }];
  styleHeader(ns.addRow(['Date', 'Chambres no show', 'Chambres non payées', 'Nom du client', 'Motifs']), 12);
  ns.views = [{ state: 'frozen', ySplit: 1 }];
  for (const x of o.noShows) { const r = ns.addRow([toDate(x.date), x.room ?? x.reference, null, x.guest, `No-show (réf. ${x.reference})`]); styleBody(r, 10, [4, 5]); r.getCell(1).numFmt = 'dd/mm/yyyy'; }
  for (const x of o.unpaid) { const r = ns.addRow([toDate(x.date), null, x.room ?? '—', x.guest, `Solde à encaisser : ${Math.round(x.balance).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')}`]); styleBody(r, 10, [4, 5]); r.getCell(1).numFmt = 'dd/mm/yyyy'; }
  if (o.noShows.length + o.unpaid.length === 0) { const r = ns.addRow([null, null, null, 'Aucun no-show ni départ non payé ce mois.', null]); styleBody(r, 10, [4]); }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function yearWorkbook(o: { hotelName: string; year: string; months: YearMonthRow[]; total: MonthTotals; currency: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PMS Audit'; wb.title = `Rapport d'activité annuel - ${o.hotelName} - ${o.year}`;
  const ws = wb.addWorksheet(`Synthèse ${o.year}`);
  ws.columns = [{ width: 18 }, { width: 11 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 18 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 11 }, { width: 12 }, { width: 14 }, { width: 14 }];
  styleHeader(ws.addRow(['Mois', 'Taux % de CHB', `ADR (${o.currency})`, `RevPAR (${o.currency})`, `TRevPAR (${o.currency})`, `CA facturé HT (${o.currency})`, 'Arrivées', 'Départs', 'No-shows', 'Annulations', 'Délogements', 'Jours avec réclamation', 'Taux % de SDR (moyen)']), 10);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const money = '#,##0';
  for (const m of o.months) {
    const r = ws.addRow([m.label, m.occupancy, m.perf?.adr ?? null, m.perf?.revpar ?? null, m.perf?.trevpar ?? null, m.billedHt, m.arrivals, m.departures, m.noShows, m.cancellations, m.evictions || null, m.complaints || null, m.sdrRate]);
    styleBody(r, 10, [1]); r.getCell(2).numFmt = '0.00'; [3, 4, 5, 6].forEach((c) => (r.getCell(c).numFmt = money)); r.getCell(13).numFmt = '0.00';
  }
  const t = o.total;
  const tr = ws.addRow([`TOTAL ${o.year}`, t.occupancy, null, null, null, t.billedHt, t.arrivals, t.departures, t.noShows, t.cancellations, t.evictions || null, t.complaints || null, t.sdrRate]);
  styleBody(tr, 10, [1]); tr.eachCell((c) => { c.font = { name: FONT, size: 10, bold: true }; });
  tr.getCell(2).numFmt = '0.00'; tr.getCell(6).numFmt = money; tr.getCell(13).numFmt = '0.00';
  ws.addRow([]);
  const note = ws.addRow([`${o.hotelName} · ${o.year} · taux de chambres : nuits occupées ÷ chambres-nuits disponibles ; ADR, RevPAR et TRevPAR hors taxe (TRevPAR = CA facturé HT ÷ chambres disponibles).`]);
  note.getCell(1).font = { name: FONT, size: 8, italic: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
