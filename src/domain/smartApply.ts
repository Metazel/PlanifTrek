import { addDays, diffDays } from './dates';
import { addEvent, addStop, cleanText, updateStop } from './edit';
import { saveRental } from './rental';
import { AIRPORT_INFO, type Leg, type Proposal } from './smart';
import { addTransport, legOf, updateTransport } from './transport';
import type { Id, ISODate, Stop, Trip } from './types';

/**
 * Applique une proposition de la saisie en une phrase au voyage. Règles :
 * - une étape du même nom aux dates proches est prolongée plutôt que dupliquée ;
 * - les étapes sont rangées dans l'ordre chronologique (date, puis heure) ;
 * - un vol crée au besoin les étapes de passage « aéroport » de départ et d'arrivée ;
 * - un hébergement, un événement se rangent dans l'étape qui couvre leur date.
 * Lève une erreur lisible si une information indispensable manque.
 */
export interface Applied {
  trip: Trip;
  summary: string;
  /** Étapes créées, à placer ensuite sur la carte. */
  newStops: Id[];
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const same = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
};

const ordered = (t: Trip) => t.stopOrder.map((id) => t.stops[id]).filter((s): s is Stop => !!s);
const key = (s: Stop) => `${s.arrival} ${s.arrivalTime ?? s.departureTime ?? '23:00'}`;

/** Position chronologique d'une nouvelle étape. */
function chronoIndex(t: Trip, s: Stop): number {
  return ordered(t).filter((x) => key(x) <= key(s)).length;
}

function stopFor(t: Trip, date: ISODate | undefined, name?: string): Stop | undefined {
  const list = ordered(t);
  if (name) {
    const byName = list.filter((s) => same(s.name, name));
    return byName.find((s) => !date || (s.arrival <= date && date <= s.departure)) ?? (date ? undefined : byName[0]);
  }
  if (!date) return undefined;
  const covering = list.filter((s) => s.arrival <= date && date <= s.departure);
  return covering.find((s) => s.kind !== 'passage' && date < s.departure) ?? covering.find((s) => s.kind !== 'passage') ?? covering[0];
}

function lastDeparture(t: Trip): ISODate | undefined {
  return ordered(t).map((s) => s.departure).sort().at(-1);
}

function defaultTz(t: Trip): string {
  return ordered(t).find((s) => s.kind !== 'passage')?.timeZone ?? ordered(t)[0]?.timeZone ?? 'Europe/Paris';
}

function createStop(t: Trip, id: Id, s: Omit<Stop, 'id'>): Trip {
  const input = { ...s };
  return addStop(t, id, input, chronoIndex(t, { ...s, id }));
}

function airportStop(t: Trip, newId: () => Id, leg: Leg, date: ISODate, side: 'from' | 'to', created: Id[]): [Trip, Stop] {
  const info = leg.code ? AIRPORT_INFO[leg.code] : undefined;
  const name = info ? `${info[0]} (${leg.code})` : leg.place;
  const existing = ordered(t).find((s) => s.arrival <= date && date <= s.departure && (same(s.name, name) || same(s.name, leg.place)));
  if (existing) return [t, existing];
  const id = newId();
  created.push(id);
  const tz = info?.[1] ?? defaultTz(t);
  const next = createStop(t, id, {
    name,
    kind: 'passage',
    timeZone: tz,
    arrival: date,
    departure: date,
    ...(leg.time ? (side === 'from' ? { departureTime: leg.time } : { arrivalTime: leg.time }) : {}),
  });
  return [next, next.stops[id] as Stop];
}

export function applyProposal(trip: Trip, p: Proposal, newId: () => Id, ref: ISODate): Applied {
  const created: Id[] = [];
  switch (p.type) {
    case 'etape': {
      const arrival = p.arrival ?? lastDeparture(trip) ?? ref;
      const departure = p.departure ?? addDays(arrival, p.nights ?? 1);
      if (diffDays(arrival, departure) < 0) throw new Error('Le départ est avant l’arrivée.');
      const near = ordered(trip).find((s) => same(s.name, p.name) && s.kind !== 'passage' && s.arrival <= departure && arrival <= s.departure);
      if (near) {
        const t = updateStop(trip, near.id, { ...near, arrival: arrival < near.arrival ? arrival : near.arrival, departure: departure > near.departure ? departure : near.departure });
        return { trip: t, summary: `Étape ${near.name} : ${t.stops[near.id]?.arrival} → ${t.stops[near.id]?.departure}`, newStops: [] };
      }
      const id = newId();
      const t = createStop(trip, id, { name: cleanText(p.name, 80), kind: departure === arrival ? 'passage' : 'ville', timeZone: defaultTz(trip), arrival, departure });
      return { trip: t, summary: `Étape ${p.name} créée (${arrival} → ${departure})`, newStops: [id] };
    }
    case 'hebergement': {
      let t = trip;
      let stop = stopFor(t, p.checkIn, p.city) ?? stopFor(t, p.checkIn);
      if (!stop && p.city && p.checkIn) {
        const id = newId();
        created.push(id);
        t = createStop(t, id, { name: p.city, kind: 'ville', timeZone: defaultTz(t), arrival: p.checkIn, departure: p.checkOut ?? addDays(p.checkIn, 1) });
        stop = t.stops[id];
      }
      if (!stop) throw new Error('Indiquez la ville (dans l’adresse) ou les dates de séjour.');
      const checkIn = p.checkIn ?? stop.arrival;
      const checkOut = p.checkOut ?? (stop.departure > checkIn ? stop.departure : addDays(checkIn, 1));
      t = addEvent(t, newId(), {
        stopId: stop.id,
        kind: 'hebergement',
        title: p.title,
        checkIn,
        checkOut,
        ...(p.address ? { address: p.address } : {}),
        ...(p.checkInTime ? { checkInTime: p.checkInTime } : {}),
        ...(p.checkOutTime ? { checkOutTime: p.checkOutTime } : {}),
        ...(p.host || p.phone ? { contact: { name: p.host ?? 'Hôte', ...(p.phone ? { phone: p.phone } : {}) } } : {}),
        ...(p.link ? { link: p.link } : {}),
        ...(p.bookingRef ? { bookingRef: p.bookingRef } : {}),
      });
      return { trip: t, summary: `Hébergement « ${p.title} » à ${stop.name} (${checkIn} → ${checkOut})`, newStops: created };
    }
    case 'trajet': {
      if (!p.date) throw new Error('Indiquez la date du trajet (ex. le 03/08/2026).');
      const [t1, from] = airportStop(trip, newId, p.from, p.date, 'from', created);
      const arrDate = p.from.time && p.to.time && p.to.time < p.from.time ? addDays(p.date, 1) : p.date;
      const [t2, to] = airportStop(t1, newId, p.to, arrDate, 'to', created);
      let t = t2;
      let leg = legOf(t, from.id, to.id);
      if (!leg) {
        t = addTransport(t, newId(), from.id, to.id);
        leg = legOf(t, from.id, to.id);
      }
      if (!leg) throw new Error('Trajet impossible à créer.');
      const place = (l: Leg) => `${l.place}${l.terminal ? ` T${l.terminal}` : ''}`;
      const ref = [p.flightNo, p.bookingRef].filter(Boolean).join(' · ').slice(0, 40);
      t = updateTransport(t, leg.id, {
        mode: p.mode,
        status: ref ? 'reserve' : 'brouillon',
        departure: { place: place(p.from), at: `${p.date}T${p.from.time ?? '12:00'}`, timeZone: from.timeZone },
        arrival: { place: place(p.to), at: `${arrDate}T${p.to.time ?? '12:00'}`, timeZone: to.timeZone },
        ...(ref ? { bookingRef: ref } : {}),
        ...(p.mode === 'avion' ? { important: true } : {}),
      });
      return { trip: t, summary: `Trajet ${from.name} → ${to.name} le ${p.date}`, newStops: created };
    }
    case 'location': {
      const range = ordered(trip);
      const from = p.from ?? range[0]?.arrival;
      const to = p.to ?? lastDeparture(trip);
      if (!from || !to) throw new Error('Indiquez les dates de location (du … au …).');
      const tz = defaultTz(trip);
      const where = p.place && /^\w{1,3}$/.test(p.place) ? `Terminal ${p.place}` : p.place ?? 'Agence';
      const t = saveRental(trip, newId(), {
        agency: p.agency,
        pickup: { place: where, at: `${from}T10:00`, timeZone: tz },
        dropoff: { place: where, at: `${to}T10:00`, timeZone: tz },
        important: true,
        ...(p.bookingRef ? { bookingRef: p.bookingRef } : {}),
        ...(p.phone ? { phone: p.phone } : {}),
        ...(p.link ? { link: p.link } : {}),
      });
      return { trip: t, summary: `Location ${p.agency} du ${from} au ${to}`, newStops: [] };
    }
    case 'evenement': {
      if (!p.date) throw new Error('Indiquez la date (ex. 17/08/2026).');
      const stop = stopFor(trip, p.date);
      if (!stop) throw new Error('Aucune étape ne couvre cette date : ajoutez d’abord l’étape.');
      const t = addEvent(trip, newId(), {
        stopId: stop.id,
        kind: p.kind,
        title: p.title,
        date: p.date,
        ...(p.endDate && p.endDate > p.date ? { endDate: p.endDate } : {}),
        ...(p.time ? { time: p.time } : {}),
        ...(p.important ? { important: true } : {}),
        ...(p.address ? { address: p.address } : {}),
      });
      return { trip: t, summary: `« ${p.title} » le ${p.date} à ${stop.name}`, newStops: [] };
    }
  }
}
