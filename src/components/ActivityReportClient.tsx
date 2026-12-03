'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatCurrency, formatDate } from '@/lib/formatters';
import { meetingRoomRate, parseMeetingRooms, totalsOf, type ActivityDay, type DayNotes, type MonthTotals, type YearMonthRow } from '@/lib/activityReport';
import type { NoShowRow, UnpaidRow } from '@/lib/activityWorkbook';

type Period = 'day' | 'month' | 'year';
type Field = keyof DayNotes;
const todayLocal = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(2).replace('.', ',')} %`);

const FIELDS: { key: Field; label: string; numeric?: boolean; wide?: boolean; hint?: string }[] = [
  { key: 'sdr', label: 'Salles de réunion', hint: 'Baobab / Vanilla' }, { key: 'loyalRooms', label: 'Résa clients fidèles', hint: 'n° de chambres' },
  { key: 'directRooms', label: 'Résa directes', hint: 'n° de chambres' }, { key: 'evictions', label: 'Délogements', numeric: true },
  { key: 'works', label: 'Travaux', numeric: true }, { key: 'rateRequests', label: 'Flux / demandes de tarifs', numeric: true },
  { key: 'complaints', label: 'Réclamations', wide: true }, { key: 'handover', label: 'Évaluation de passation', wide: true }, { key: 'techIssues', label: 'Problème technique', wide: true },
];

/** Rapport d'activite : journalier, mensuel (modele RAP_ACT de l'hotel) et annuel. Les colonnes du systeme se remplissent seules ; les autres se saisissent par jour. */
export function ActivityReportClient({ hotelId }: { hotelId: string }) {
  const [period, setPeriod] = useState<Period>('month');
  const [date, setDate] = useState(todayLocal());
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const [year, setYear] = useState(todayLocal().slice(0, 4));
  const [days, setDays] = useState<ActivityDay[]>([]);
  const [totals, setTotals] = useState<MonthTotals | null>(null);
  const [day, setDay] = useState<ActivityDay | null>(null);
  const [lists, setLists] = useState<{ noShows: NoShowRow[]; unpaid: UnpaidRow[] }>({ noShows: [], unpaid: [] });
  const [years, setYears] = useState<{ months: YearMonthRow[]; total: MonthTotals } | null>(null);
  const [currency, setCurrency] = useState('MGA');
  const [lastSnap, setLastSnap] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const money = (n: number) => formatCurrency(n, currency);

  const load = useCallback(async () => {
    setLoading(true);
    const arg = period === 'day' ? date : period === 'month' ? month : year;
    const res = await fetch(`/api/activity-report?hotelId=${hotelId}&period=${period}&date=${arg}`);
    const json = await res.json();
    setLoading(false);
    if (!res.ok) return setError(json.error ?? 'Échec du chargement');
    setError(null); setCurrency(json.currencyCode ?? 'MGA'); setLastSnap(json.lastSnapshot ?? null);
    if (period === 'month') { setDays(json.days); setTotals(json.totals); }
    if (period === 'day') { setDay(json.day); setLists({ noShows: json.noShows, unpaid: json.unpaid }); }
    if (period === 'year') setYears({ months: json.months, total: json.total });
  }, [hotelId, period, date, month, year]);

  useEffect(() => { void load(); }, [load]);

  /** Enregistre un champ saisi puis met a jour la ligne localement (le taux des salles se recalcule sans recharger). */
  async function save(forDate: string, field: Field, raw: string) {
    const value = FIELDS.find((f) => f.key === field)?.numeric ? (raw.trim() === '' ? null : Number(raw)) : raw;
    const res = await fetch('/api/activity-report/notes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: forDate, [field]: value }) });
    const json = await res.json();
    if (!res.ok) return setError(json.error ?? 'Enregistrement impossible');
    setError(null); setSaved(`${formatDate(forDate)} enregistré`);
    const patch = (d: ActivityDay): ActivityDay => {
      if (d.date !== forDate) return d;
      const notes = { ...d.notes, [field]: value } as DayNotes;
      const names = parseMeetingRooms(notes.sdr);
      return { ...d, notes, sdrNames: names, sdrRate: meetingRoomRate(names) };
    };
    setDays((cur) => { const next = cur.map(patch); setTotals(totalsOf(next)); return next; });
    setDay((cur) => (cur ? patch(cur) : cur));
  }

  const input = (d: ActivityDay, f: (typeof FIELDS)[number], cls = '') => (
    <input key={`${d.date}-${f.key}-${String(d.notes[f.key] ?? '')}`} aria-label={`${f.label} ${d.date}`} defaultValue={d.notes[f.key] === null ? '' : String(d.notes[f.key])} placeholder={f.hint ?? ''}
      type={f.numeric ? 'number' : 'text'} min={f.numeric ? 0 : undefined} maxLength={500}
      onBlur={(e) => { const v = e.target.value; if (v !== (d.notes[f.key] === null ? '' : String(d.notes[f.key]))) void save(d.date, f.key, v); }}
      className={`field w-full ${cls}`} />
  );

  const exportHref = period === 'year' ? `/api/activity-report?hotelId=${hotelId}&period=year&date=${year}&format=xlsx` : `/api/activity-report?hotelId=${hotelId}&period=month&date=${period === 'day' ? date.slice(0, 7) : month}&format=xlsx`;

  return (
    <div className="max-w-[1400px]">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Rapport d&apos;activité</h1>
          <p className="page-subtitle">Occupation, mouvements et CA calculés par le système ; salles, délogements, travaux, réclamations et passation saisis par jour{lastSnap ? ` · indicateurs au ${formatDate(lastSnap)}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Période">
            {([['day', 'Journalier'], ['month', 'Mensuel'], ['year', 'Annuel']] as [Period, string][]).map(([p, label]) => (
              <button key={p} role="tab" aria-selected={period === p} onClick={() => setPeriod(p)} className={`rounded px-3 py-1.5 text-sm ${period === p ? 'bg-brass text-ink-900' : 'border border-black/15 text-black/70'}`}>{label}</button>
            ))}
          </div>
          {period === 'day' && <div><label htmlFor="ar-d" className="field-label">Jour</label><input id="ar-d" type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} className="field" /></div>}
          {period === 'month' && <div><label htmlFor="ar-m" className="field-label">Mois</label><input id="ar-m" type="month" value={month} max={todayLocal().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="field" /></div>}
          {period === 'year' && <div><label htmlFor="ar-y" className="field-label">Année</label><input id="ar-y" type="number" min={2024} max={Number(todayLocal().slice(0, 4))} value={year} onChange={(e) => /^\d{4}$/.test(e.target.value) && setYear(e.target.value)} className="field w-24" /></div>}
          {period !== 'day' && <a href={exportHref} className="btn-primary btn-sm">Télécharger Excel</a>}
          {period === 'day' && <a href={exportHref} className="btn-secondary btn-sm">Excel du mois</a>}
        </div>
      </header>

      {error && <p role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {saved && !error && <p role="status" className="mb-3 text-sm text-emerald-700">{saved}</p>}
      {loading && <p className="mb-2 text-sm text-black/60">Chargement…</p>}

      {period === 'month' && totals && (
        <>
          <section aria-label="Synthèse du mois" className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="panel p-3"><p className="field-label">Occupation du mois</p><p className="text-lg font-semibold tabular">{pct(totals.occupancy)}</p></div>
            <div className="panel p-3"><p className="field-label">Arrivées</p><p className="text-lg font-semibold tabular">{totals.arrivals}</p></div>
            <div className="panel p-3"><p className="field-label">Départs</p><p className="text-lg font-semibold tabular">{totals.departures}</p></div>
            <div className="panel p-3"><p className="field-label">No-shows</p><p className="text-lg font-semibold tabular">{totals.noShows}</p></div>
            <div className="panel p-3"><p className="field-label">CA facturé HT</p><p className="text-lg font-semibold tabular">{money(totals.billedHt)}</p></div>
            <div className="panel p-3"><p className="field-label">Salles (moyenne)</p><p className="text-lg font-semibold tabular">{pct(totals.sdrRate)}</p></div>
          </section>
          <div className="overflow-x-auto rounded border border-black/10 bg-white">
            <table className="w-full min-w-[1500px] text-left text-sm">
              <thead><tr className="border-b border-black/10 bg-blue-50 text-xs uppercase tracking-wide text-black/70">
                <th className="px-2 py-2">Date</th><th className="px-2">Taux % CHB</th><th className="px-2">Taux % SDR</th>
                {FIELDS.map((f) => <th key={f.key} className={`px-2 ${f.wide ? 'min-w-[200px]' : 'min-w-[110px]'}`}>{f.label}</th>)}
                <th className="px-2">Arr.</th><th className="px-2">Dép.</th><th className="px-2">No-show</th>
              </tr></thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date} className={`border-b border-black/5 ${d.date > todayLocal() ? 'opacity-60' : ''}`}>
                    <td className="whitespace-nowrap px-2 py-1 tabular">{formatDate(d.date)}</td>
                    <td className="px-2 tabular">{d.occupancy === null ? '—' : d.occupancy.toFixed(2).replace('.', ',')}</td>
                    <td className="px-2 tabular">{d.sdrRate === null ? '—' : d.sdrRate}</td>
                    {FIELDS.map((f) => <td key={f.key} className="px-1 py-1">{input(d, f)}</td>)}
                    <td className="px-2 tabular">{d.arrivals || ''}</td><td className="px-2 tabular">{d.departures || ''}</td><td className="px-2 tabular">{d.noShows || ''}</td>
                  </tr>
                ))}
                <tr className="bg-black/5 font-semibold"><td className="px-2 py-2">Moyenne / total</td><td className="px-2 tabular">{totals.occupancy === null ? '—' : totals.occupancy.toFixed(2).replace('.', ',')}</td><td className="px-2 tabular">{totals.sdrRate === null ? '—' : totals.sdrRate}</td>
                  <td colSpan={3} /><td className="px-2 tabular">{totals.evictions || ''}</td><td className="px-2 tabular">{totals.works || ''}</td><td className="px-2 tabular">{totals.rateRequests || ''}</td><td colSpan={3} className="px-2">{totals.complaints ? `${totals.complaints} jour(s)` : ''}</td>
                  <td className="px-2 tabular">{totals.arrivals}</td><td className="px-2 tabular">{totals.departures}</td><td className="px-2 tabular">{totals.noShows}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-black/60">Taux % CHB : nuits occupées ÷ chambres disponibles d&apos;après les séjours enregistrés dans le PMS (check-in / check-out à jour). Taux % SDR : salles saisies ÷ 2. Saisie enregistrée automatiquement en quittant la cellule.</p>
        </>
      )}

      {period === 'day' && (
        <>
          {day ? (
            <section aria-label="Jour" className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="panel p-3"><p className="field-label">Taux % CHB</p><p className="text-lg font-semibold tabular">{pct(day.occupancy)}</p><p className="text-xs text-black/60">{day.roomsOccupied ?? '—'} / {day.roomsAvailable ?? '—'} chambres</p></div>
              <div className="panel p-3"><p className="field-label">Arrivées</p><p className="text-lg font-semibold tabular">{day.arrivals}</p></div>
              <div className="panel p-3"><p className="field-label">Départs</p><p className="text-lg font-semibold tabular">{day.departures}</p></div>
              <div className="panel p-3"><p className="field-label">No-shows</p><p className="text-lg font-semibold tabular">{day.noShows}</p><p className="text-xs text-black/60">annulations : {day.cancellations}</p></div>
              <div className="panel p-3"><p className="field-label">CA facturé HT</p><p className="text-lg font-semibold tabular">{money(day.billedHt)}</p><p className="text-xs text-black/60">TTC {money(day.billedTtc)}</p></div>
              <div className="panel p-3"><p className="field-label">Taux % SDR</p><p className="text-lg font-semibold tabular">{day.sdrRate === null ? '—' : day.sdrRate}</p></div>
            </section>
          ) : <p className="mb-3 text-sm text-black/60">Aucune donnée pour ce jour.</p>}
          {day && (
            <section aria-label="Saisies du jour" className="panel mb-4 p-4">
              <h2 className="mb-3 font-display text-lg">Saisies du {formatDate(day.date)}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {FIELDS.map((f) => <div key={f.key} className={f.wide ? 'sm:col-span-3' : ''}><label className="field-label">{f.label}</label>{input(day, f)}</div>)}
              </div>
            </section>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="No-shows" className="panel p-4"><h2 className="mb-2 font-display text-lg">No-shows ({lists.noShows.length})</h2>
              {lists.noShows.length === 0 ? <p className="text-sm text-black/60">Aucun.</p> : <ul className="divide-y divide-black/10 text-sm">{lists.noShows.map((x) => <li key={x.reference} className="flex justify-between gap-3 py-1.5"><span>{x.guest}<span className="block text-xs text-black/50 tabular">{x.reference}</span></span><span className="tabular">{money(x.amount)}</span></li>)}</ul>}</section>
            <section aria-label="Départs non payés" className="panel p-4"><h2 className="mb-2 font-display text-lg">Départs avec solde à encaisser ({lists.unpaid.length})</h2>
              {lists.unpaid.length === 0 ? <p className="text-sm text-black/60">Aucun (d&apos;après les paiements saisis dans le PMS).</p> : <ul className="divide-y divide-black/10 text-sm">{lists.unpaid.map((x, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span>{x.guest}<span className="block text-xs text-black/50">ch. {x.room ?? '—'}</span></span><span className="tabular text-red-700">{money(x.balance)}</span></li>)}</ul>}</section>
          </div>
        </>
      )}

      {period === 'year' && years && (
        <div className="overflow-x-auto rounded border border-black/10 bg-white">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead><tr className="border-b border-black/10 bg-blue-50 text-xs uppercase tracking-wide text-black/70">
              <th className="px-2 py-2">Mois</th><th className="px-2 text-right">Taux % CHB</th><th className="px-2 text-right">ADR</th><th className="px-2 text-right">RevPAR</th><th className="px-2 text-right">TRevPAR</th><th className="px-2 text-right">CA facturé HT</th>
              <th className="px-2 text-right">Arrivées</th><th className="px-2 text-right">Départs</th><th className="px-2 text-right">No-shows</th><th className="px-2 text-right">Annul.</th><th className="px-2 text-right">Délog.</th><th className="px-2 text-right">SDR moy.</th>
            </tr></thead>
            <tbody>
              {years.months.map((m) => (
                <tr key={m.month} className="border-b border-black/5">
                  <td className="px-2 py-1.5 capitalize">{m.label}</td><td className="px-2 text-right tabular">{pct(m.occupancy)}</td>
                  <td className="px-2 text-right tabular">{m.perf ? money(m.perf.adr) : '—'}</td><td className="px-2 text-right tabular">{m.perf ? money(m.perf.revpar) : '—'}</td><td className="px-2 text-right tabular">{m.perf ? money(m.perf.trevpar) : '—'}</td>
                  <td className="px-2 text-right tabular">{money(m.billedHt)}</td><td className="px-2 text-right tabular">{m.arrivals}</td><td className="px-2 text-right tabular">{m.departures}</td><td className="px-2 text-right tabular">{m.noShows}</td><td className="px-2 text-right tabular">{m.cancellations}</td><td className="px-2 text-right tabular">{m.evictions || ''}</td><td className="px-2 text-right tabular">{m.sdrRate === null ? '—' : m.sdrRate}</td>
                </tr>
              ))}
              <tr className="bg-black/5 font-semibold"><td className="px-2 py-2">Total {year}</td><td className="px-2 text-right tabular">{pct(years.total.occupancy)}</td><td colSpan={3} /><td className="px-2 text-right tabular">{money(years.total.billedHt)}</td><td className="px-2 text-right tabular">{years.total.arrivals}</td><td className="px-2 text-right tabular">{years.total.departures}</td><td className="px-2 text-right tabular">{years.total.noShows}</td><td className="px-2 text-right tabular">{years.total.cancellations}</td><td className="px-2 text-right tabular">{years.total.evictions || ''}</td><td className="px-2 text-right tabular">{years.total.sdrRate === null ? '—' : years.total.sdrRate}</td></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
