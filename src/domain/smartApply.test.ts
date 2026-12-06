import { describe, expect, it } from 'vitest';
import { createTrip } from './edit';
import { parseLines } from './smart';
import { applyProposal } from './smartApply';
import { summarize } from './summary';
import type { Trip } from './types';

/** Le voyage d'août 2026 de David, saisi ligne à ligne comme dans son tableur. */
const LINES = `Avion MRS terminal 1 (10:00) - TLV teminal 3 (14:50) le 03/08/2026 El-Al booking code : X9HE4W vol LY322
Jerusalem du 03/08/2026 au 07/08/2026
16 Helets Street, Jerusalem _ arrivée : 16:00 _ hote : Uriel Tel : 050 111 2222
Ein Bokek du 07/08/2026 au 09/08/2026
Hôtel Départ 11:00 _ Bareket 36, Arad, 89067, Israël du 07/08/2026 au 09/08/2026
Netanya du 09/08/2026 au 15/08/2026
6 propes, Netanya _ arrivée 15:00 _ hote : Orit Tel : 050 333 4444
Shabbat Kalah ven 13/08/2026 - sam 14/08/2026 (adresse : xxx)
Bat Yam du 15/08/2026 au 20/08/2026
56 Derech Ben Gurion, Bat Yam _ arrivée 15:00 _ hote : David Tel : 050 555 6666
Mariage 17/08/2026 (adresse synagogue : xxx)
EuropCar _ reservation : AB12345 _ terminal prise en charge : 3 du 03/08/2026 au 22/08/2026
Retour avion TLV terminal 3 (05:25) - MRS terminal 1 (08:50) le 22/08/2026 El-Al booking code : X9HE4W vol LY321`;

let n = 0;
const id = () => `s${++n}`;

describe('saisie en une phrase appliquée au voyage', () => {
  it('reconstruit le voyage d’août du tableur dans l’ordre chronologique', () => {
    let t: Trip = createTrip('t', 'Israël août 2026');
    const errors: string[] = [];
    for (const { line, proposal } of parseLines(LINES, '2026-06-01')) {
      try {
        t = applyProposal(t, proposal!, id, '2026-06-01').trip;
      } catch (e) {
        errors.push(`${line} → ${(e as Error).message}`);
      }
    }
    expect(errors).toEqual([]);
    const names = t.stopOrder.map((s) => t.stops[s]!.name);
    expect(names).toEqual(['Marseille (MRS)', 'Tel Aviv (TLV)', 'Jerusalem', 'Ein Bokek', 'Netanya', 'Bat Yam', 'Tel Aviv (TLV)', 'Marseille (MRS)']);
    const s = summarize(t)!;
    expect(s).toMatchObject({ start: '2026-08-03', end: '2026-08-22', transports: { reserved: 2 } });
    // Du 20 au 22 : « A définir !!! » dans le tableur → signalé comme trou dans le voyage.
    expect(s.alerts.filter((a) => a.kind === 'trou-entre-etapes')).toEqual([expect.objectContaining({ days: 2 })]);
    const lodging = t.events.find((e) => e.address === '16 Helets Street, Jerusalem');
    expect(lodging).toMatchObject({ checkIn: '2026-08-03', checkOut: '2026-08-07', checkInTime: '16:00', contact: { name: 'Uriel', phone: '050 111 2222' } });
    expect(t.events.find((e) => e.title === 'Shabbat Kalah')).toMatchObject({ date: '2026-08-13', endDate: '2026-08-14', important: true });
    const out = t.transports.find((x) => x.mode === 'avion');
    expect(out).toMatchObject({ status: 'reserve', bookingRef: 'LY322 · X9HE4W', departure: { place: 'Marseille T1', at: '2026-08-03T10:00', timeZone: 'Europe/Paris' } });
    expect(t.rentals?.[0]).toMatchObject({ agency: 'Europcar', bookingRef: 'AB12345', pickup: { place: 'Terminal 3' } });
  });

  it('étape répétée : prolongée, pas dupliquée ; erreurs explicites', () => {
    let t = createTrip('t', 'x');
    t = applyProposal(t, { type: 'etape', name: 'Netanya', arrival: '2026-08-09', departure: '2026-08-12' }, id, '2026-06-01').trip;
    t = applyProposal(t, { type: 'etape', name: 'netanya', arrival: '2026-08-11', departure: '2026-08-15' }, id, '2026-06-01').trip;
    expect(t.stopOrder).toHaveLength(1);
    expect(t.stops[t.stopOrder[0]!]).toMatchObject({ arrival: '2026-08-09', departure: '2026-08-15' });
    expect(() => applyProposal(t, { type: 'evenement', title: 'X', kind: 'activite', important: false }, id, '2026-06-01')).toThrow('Indiquez la date');
    expect(() => applyProposal(t, { type: 'evenement', title: 'X', kind: 'activite', important: false, date: '2026-09-01' }, id, '2026-06-01')).toThrow('Aucune étape');
  });
});

describe('sécurité des champs libres', () => {
  it('rejette les liens non https et tronque les champs longs', async () => {
    const { addEvent, cleanExtras } = await import('./edit');
    expect(cleanExtras({ link: 'javascript:alert(1)' })).toEqual({});
    expect(cleanExtras({ link: 'https://a.b/"><script>' })).toEqual({});
    expect(cleanExtras({ address: 'x'.repeat(400), notes: '  \u0007ok ' })).toEqual({ address: 'x'.repeat(300), notes: 'ok' });
    let t = createTrip('t', 'x');
    t = applyProposal(t, { type: 'etape', name: 'A', arrival: '2026-08-01', departure: '2026-08-03' }, id, '2026-06-01').trip;
    t = addEvent(t, 'e1', { stopId: t.stopOrder[0]!, kind: 'visite', title: 'V', date: '2026-08-02', link: 'http://insecure.example' });
    expect(t.events[0]!.link).toBeUndefined();
  });
});
