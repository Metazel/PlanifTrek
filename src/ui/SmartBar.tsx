import { useId, useState, type FormEvent } from 'react';
import { describe, parseLines, type ParseLine } from '../domain/smart';
import { applyProposal } from '../domain/smartApply';
import { tripPoints } from '../domain/pack';
import { updateStop } from '../domain/edit';
import type { Id, Trip } from '../domain/types';
import { newId, useStore } from '../state/store';
import { btn, field } from './Dialog';
import { searchPlace } from './geocode';
import { todayISO } from './format';

const EXAMPLES = [
  'Jérusalem du 03/08 au 07/08',
  'Avion MRS T1 (10:00) - TLV T3 (14:50) le 03/08',
  '16 Helets Street, Jerusalem _ arrivée : 16:00 _ hôte : Uriel Tel : 050 111 2222',
  'Mariage 17/08 (adresse : …)',
];

/**
 * Saisie en une phrase : on écrit ou on colle (plusieurs lignes possibles, ex. depuis un tableur),
 * on vérifie ce qui a été compris, puis on crée en une fois.
 */
export function SmartBar({ trip }: { trip: Trip }) {
  const update = useStore((s) => s.update);
  const [text, setText] = useState('');
  const [lines, setLines] = useState<ParseLine[]>([]);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [report, setReport] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const hint = useId();
  const ref = trip.stopOrder.map((id) => trip.stops[id]?.arrival).filter(Boolean).sort()[0] ?? todayISO();

  const analyse = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseLines(text, ref);
    setLines(parsed);
    setKeep(parsed.map((l) => !!l.proposal));
    setReport([]);
  };

  const create = async () => {
    const done: string[] = [];
    const created: Id[] = [];
    const chosen = lines.filter((l, i) => l.proposal && keep[i]);
    update((t) => {
      let cur = t;
      for (const { line, proposal } of chosen) {
        if (!proposal) continue;
        try {
          const r = applyProposal(cur, proposal, newId, ref);
          cur = r.trip;
          created.push(...r.newStops);
          done.push(`✓ ${r.summary}`);
        } catch (err) {
          done.push(`✗ « ${line.slice(0, 60)} » : ${(err as Error).message}`);
        }
      }
      return cur;
    });
    setReport(done);
    setLines([]);
    if (done.every((d) => d.startsWith('✓'))) setText('');
    // Placement sur la carte des étapes créées : noms de villes ou d'aéroports seulement, jamais d'adresse privée.
    if (!created.length) return;
    setBusy(true);
    const pts = tripPoints(useStore.getState().current?.present ?? trip);
    const bias = pts.length
      ? { west: Math.min(...pts.map((p) => p.lon)) - 3, east: Math.max(...pts.map((p) => p.lon)) + 3, south: Math.min(...pts.map((p) => p.lat)) - 3, north: Math.max(...pts.map((p) => p.lat)) + 3 }
      : undefined;
    const placed: string[] = [];
    for (const id of created.slice(0, 8)) {
      const s = useStore.getState().current?.present.stops[id];
      if (!s || s.point) continue;
      const airport = /^(.*) \(([A-Z]{3})\)$/.exec(s.name);
      try {
        const [best] = await searchPlace(airport ? `aéroport ${airport[1]}` : s.name, undefined, bias);
        if (best && !best.approx) {
          update((t) => {
            const cur = t.stops[id];
            return cur ? updateStop(t, id, { ...cur, point: best.point, timeZone: best.timeZone ?? cur.timeZone }) : t;
          });
          placed.push(s.name);
        }
      } catch {
        break;
      }
    }
    setBusy(false);
    const missing = created.length - placed.length;
    setReport((r) => [...r, placed.length ? `📍 Placé(s) sur la carte : ${placed.join(', ')}` : '', missing > 0 ? `${missing} lieu(x) à placer dans « Détail & carte ».` : ''].filter(Boolean));
  };

  const count = keep.filter((k, i) => k && lines[i]?.proposal).length;
  const unknown = lines.filter((l) => !l.proposal);

  return (
    <section aria-labelledby="saisie" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 id="saisie" className="font-semibold">
        Ajouter en une phrase
      </h2>
      <form onSubmit={analyse} className="mt-2 flex flex-col gap-2">
        <label htmlFor="saisie-texte" className="sr-only">
          Une ou plusieurs lignes à ajouter au voyage
        </label>
        <textarea
          id="saisie-texte"
          aria-describedby={hint}
          className={`${field} min-h-20 py-2`}
          rows={Math.min(8, Math.max(2, text.split('\n').length))}
          maxLength={20000}
          value={text}
          placeholder={EXAMPLES.join('\n')}
          onChange={(e) => {
            setText(e.target.value);
            setLines([]);
          }}
        />
        <p id={hint} className="text-xs text-slate-600 dark:text-slate-400">
          Étape, vol, hébergement, location, événement : une ligne chacun. Vous pouvez coller des lignes de votre tableur. Rien n’est créé avant votre validation.
        </p>
        <div>
          <button type="submit" className={btn.secondary} disabled={!text.trim()}>
            Analyser
          </button>
        </div>
      </form>

      {lines.length > 0 && (
        <div className="mt-3 flex flex-col gap-2" aria-live="polite">
          <h3 className="text-sm font-semibold">Compris :</h3>
          <ul className="flex flex-col gap-1">
            {lines.map((l, i) => {
              if (!l.proposal) return null;
              const d = describe(l.proposal);
              return (
                <li key={i}>
                  <label className="flex min-h-11 items-start gap-2 rounded-xl border border-slate-200 p-2 text-sm dark:border-slate-700">
                    <input type="checkbox" className="mt-1 size-5" checked={keep[i] ?? false} onChange={(e) => setKeep((k) => k.map((v, j) => (j === i ? e.target.checked : v)))} />
                    <span>
                      <strong>{d.label}</strong> — {d.detail}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {unknown.length > 0 && (
            <div className="text-sm text-amber-800 dark:text-amber-300">
              <p>⚠ Non compris (à reformuler) :</p>
              <ul className="list-disc pl-5">
                {unknown.map((l, i) => (
                  <li key={i}>{l.line.slice(0, 120)}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" className={btn.primary} disabled={!count} onClick={() => void create()}>
              Créer ({count})
            </button>
            <button type="button" className={btn.secondary} onClick={() => setLines([])}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {(report.length > 0 || busy) && (
        <ul role="status" className="mt-3 flex flex-col gap-1 text-sm">
          {report.map((r, i) => (
            <li key={i} className={r.startsWith('✗') ? 'text-red-800 dark:text-red-300' : ''}>
              {r}
            </li>
          ))}
          {busy && <li>Placement sur la carte…</li>}
        </ul>
      )}
    </section>
  );
}
