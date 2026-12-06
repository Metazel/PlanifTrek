import { addDays, diffDays, isISODate } from './dates';
import type { EventKind, ISODate, LocalTime, TransportMode } from './types';

/**
 * Saisie en une phrase, sans IA : reconnaît les lignes telles qu'on les écrit dans un tableur de voyage.
 *   « Avion MRS terminal 1 (10:00) - TLV terminal 3 (14:50) le 03/08/2026 »
 *   « Jérusalem du 03/08 au 07/08 » · « Netanya 6 nuits »
 *   « 16 Helets Street, Jerusalem _ arrivée : 16:00 _ hote : Uriel Tel : 0501234567 »
 *   « EuropCar _ reservation : AB123 _ terminal prise en charge : 3 du 03/08 au 22/08 »
 *   « Shabbat Kalah ven 13/08 - sam 14/08 (adresse : …) » · « Mariage 17/08 »
 * Chaque ligne donne une proposition à vérifier avant création ; rien n'est créé sans validation.
 */

export interface Leg {
  place: string;
  code?: string;
  terminal?: string;
  time?: LocalTime;
}

export type Proposal =
  | { type: 'etape'; name: string; arrival?: ISODate; departure?: ISODate; nights?: number }
  | {
      type: 'hebergement';
      title: string;
      address?: string;
      city?: string;
      checkIn?: ISODate;
      checkOut?: ISODate;
      checkInTime?: LocalTime;
      checkOutTime?: LocalTime;
      host?: string;
      phone?: string;
      link?: string;
      bookingRef?: string;
    }
  | { type: 'trajet'; mode: TransportMode; date?: ISODate; from: Leg; to: Leg; company?: string; flightNo?: string; bookingRef?: string }
  | { type: 'location'; agency: string; from?: ISODate; to?: ISODate; place?: string; bookingRef?: string; phone?: string; link?: string }
  | { type: 'evenement'; title: string; kind: EventKind; date?: ISODate; endDate?: ISODate; time?: LocalTime; important: boolean; address?: string };

export interface ParseLine {
  line: string;
  proposal: Proposal | null;
}

const MONTHS: Record<string, number> = {
  janv: 1, janvier: 1, fevr: 2, fevrier: 2, mars: 3, avr: 4, avril: 4, mai: 5, juin: 6, juil: 7, juillet: 7,
  aout: 8, sept: 9, septembre: 9, oct: 10, octobre: 10, nov: 11, novembre: 11, dec: 12, decembre: 12,
};
/** Aéroports courants : code → nom affiché et fuseau. */
const FR = 'Europe/Paris';
export const AIRPORT_INFO: Record<string, [string, string]> = {
  MRS: ['Marseille', FR], CDG: ['Paris CDG', FR], ORY: ['Paris Orly', FR], NCE: ['Nice', FR], LYS: ['Lyon', FR], TLS: ['Toulouse', FR],
  BOD: ['Bordeaux', FR], NTE: ['Nantes', FR], MPL: ['Montpellier', FR], TLV: ['Tel Aviv', 'Asia/Jerusalem'], ETM: ['Eilat Ramon', 'Asia/Jerusalem'],
  BCN: ['Barcelone', 'Europe/Madrid'], FCO: ['Rome', 'Europe/Rome'], ATH: ['Athènes', 'Europe/Athens'], IST: ['Istanbul', 'Europe/Istanbul'],
  LHR: ['Londres', 'Europe/London'], JFK: ['New York', 'America/New_York'], DXB: ['Dubaï', 'Asia/Dubai'], TUN: ['Tunis', 'Africa/Tunis'],
  CMN: ['Casablanca', 'Africa/Casablanca'], AMM: ['Amman', 'Asia/Amman'],
};
export const AIRPORTS: Record<string, string> = Object.fromEntries(Object.entries(AIRPORT_INFO).map(([k, [n]]) => [k, n]));
const RENTERS = /\b(europcar|avis|hertz|sixt|budget|eldan|shlomo|enterprise|thrifty|alamo|rentalcars|getaround|location (de )?(voiture|v[ée]hicule)|loueur)\b/i;
const LODGING = /\b(airbnb|h[ôo]tel|appart(ement)?|g[îi]te|chambre|booking\.com|auberge|r[ée]sidence|logement|h[ée]bergement|chez l'habitant)\b/i;
const IMPORTANT = /\b(mariage|shabbat|chabbat|bar[- ]?mitsva|bat[- ]?mitsva|brit|bris|fian[çc]ailles|anniversaire|c[ée]r[ée]monie|enterrement|rendez-vous|rdv)\b/i;
const FLIGHT = /\b(avion|vol|flight|el[- ]?al|airline|a[ée]roport|terminal)\b|\b[A-Z]{2}\s?\d{2,4}\b/;

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const pad = (n: number) => String(n).padStart(2, '0');
const time = (h: string, m?: string): LocalTime | undefined => (+h < 24 && (!m || +m < 60) ? `${pad(+h)}:${m ?? '00'}` : undefined);

function makeDate(d: number, m: number, y: number | undefined, ref: ISODate): ISODate | undefined {
  let year = y ?? +ref.slice(0, 4);
  if (year < 100) year += 2000;
  let iso = `${year}-${pad(m)}-${pad(d)}`;
  if (!isISODate(iso)) return undefined;
  // Sans année : la prochaine occurrence à partir de la référence (un voyage ne se planifie pas au passé).
  if (y === undefined && diffDays(ref, iso) < -60) iso = `${year + 1}-${pad(m)}-${pad(d)}`;
  return isISODate(iso) ? iso : undefined;
}

/** Toutes les dates d'une ligne, dans l'ordre : « 03/08/2026 », « 3/8 », « 13 août », « du 10 au 13 août ». */
export function findDates(text: string, ref: ISODate): ISODate[] {
  const t = strip(text);
  const found: Array<[number, ISODate]> = [];
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/g)) {
    const d = makeDate(+(m[1] ?? ''), +(m[2] ?? ''), m[3] ? +m[3] : undefined, ref);
    if (d) found.push([m.index ?? 0, d]);
  }
  for (const m of t.matchAll(/\b(?:du\s+)?(\d{1,2})(?:er)?\s+(?:au|-|a)\s+(\d{1,2})(?:er)?\s+([a-z]+)\.?(?:\s+(\d{4}))?/g)) {
    const mo = MONTHS[(m[3] ?? '')];
    if (!mo) continue;
    const a = makeDate(+(m[1] ?? ''), mo, m[4] ? +m[4] : undefined, ref);
    const b = makeDate(+(m[2] ?? ''), mo, m[4] ? +m[4] : undefined, ref);
    if (a && b) found.push([m.index ?? 0, a], [(m.index ?? 0) + 1, b]);
  }
  for (const m of t.matchAll(/\b(\d{1,2})(?:er)?\s+([a-z]+)\.?(?:\s+(\d{4}))?/g)) {
    const mo = MONTHS[(m[2] ?? '')];
    if (!mo) continue;
    const d = makeDate(+(m[1] ?? ''), mo, m[3] ? +m[3] : undefined, ref);
    if (d && !found.some(([, x]) => x === d)) found.push([m.index ?? 0, d]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, d]) => d).filter((d, i, all) => all.indexOf(d) === i);
}

const field = (text: string, names: string) => new RegExp(`\\b(?:${names})\\s*:?\\s*([^_|;\\n]+?)(?=\\s*(?:_|\\||;|$|\\b(?:tel|t[ée]l[ée]phone|h[ôo]te|hote|arriv[ée]e|d[ée]part|r[ée]servation|ref|booking)\\b))`, 'i').exec(text)?.[1]?.trim();

function phoneOf(text: string): string | undefined {
  const m = /\bt[ée]l(?:[ée]phone)?\s*:?\s*(\+?[\d][\d ().-]{5,22}\d)/i.exec(text);
  return m?.[1]?.trim();
}
function refOf(text: string): string | undefined {
  const m = /\b(?:booking code|r[ée]servation|r[ée]f(?:[ée]rence)?|code|confirmation)\s*:?\s*(?:n[°o]\s*)?([A-Z0-9][A-Z0-9-]{3,})\b/i.exec(text);
  return m?.[1];
}
const linkOf = (text: string) => /https:\/\/[^\s<>"]+/.exec(text)?.[0];

/** Un côté d'un trajet : « MRS terminal 1 (10:00) », « TLV T3 14:50 », « Jérusalem ». */
function legOf(part: string): Leg {
  const code = /\b([A-Z]{3})\b/.exec(part)?.[1];
  const terminal = (/\bte?r?minal\s*(\w{1,3})\b/i.exec(part) ?? /\bT(\d{1,2})\b/.exec(part))?.[1];
  const tm = /(\d{1,2})\s*[:h]\s*(\d{2})/.exec(part);
  const t = tm ? time((tm[1] ?? ''), tm[2]) : undefined;
  const place = code && AIRPORTS[code] ? AIRPORTS[code] : part.replace(/\(.*?\)|\bte?r?minal\s*\w{1,3}\b|\bT\d{1,2}\b|\d{1,2}\s*[:h]\s*\d{2}|\b(retour|aller|avion|vol|train|bus|le|du)\b/gi, '').replace(/[()_]/g, ' ').replace(/\s+/g, ' ').trim();
  return { place: place || code || '?', ...(code ? { code } : {}), ...(terminal ? { terminal } : {}), ...(t ? { time: t } : {}) };
}

function guessKind(text: string): EventKind {
  if (/\b(mariage|shabbat|chabbat|mitsva|f[êe]te|soir[ée]e|c[ée]r[ée]monie)\b/i.test(text)) return 'evenement';
  if (/\b(d[îi]ner|d[ée]jeuner|brunch|resto|repas|petit[- ]d[ée]j)/i.test(text)) return 'repas';
  if (/\b(famille|cousins?|chez )/i.test(text)) return 'famille';
  if (/\b(visite|mus[ée]e|parc|massada|plage|baignade|vieille ville|site)\b/i.test(text)) return 'visite';
  return 'activite';
}

/** Analyse une ligne. `ref` : date de référence pour l'année (début du voyage ou aujourd'hui). */
export function parseLine(raw: string, ref: ISODate): Proposal | null {
  // « _ » sert de séparateur dans les tableurs : on l'isole pour reconnaître les champs.
  const line = raw.replace(/_/g, ' _ ').replace(/\s+/g, ' ').trim();
  if (line.length < 2) return null;
  const dates = findDates(line, ref);
  const nightsM = /\b(\d{1,2})\s*nuits?\b/i.exec(line);
  const nights = nightsM ? +(nightsM[1] ?? '') : undefined;
  const link = linkOf(line);
  const text = link ? line.replace(link, ' ') : line;

  // 1. Trajet aérien (ou train, bus, bateau) : « A (hh:mm) - B (hh:mm) ».
  const twoTimes = [...text.matchAll(/(\d{1,2})\s*[:h]\s*(\d{2})/g)].length >= 2;
  const isTrain = /\b(train|tgv|rail)\b/i.test(text);
  const isBus = /\b(bus|car|navette)\b/i.test(text);
  const isBoat = /\b(bateau|ferry|traversier)\b/i.test(text);
  if ((FLIGHT.test(text) || isTrain || isBus || isBoat) && (twoTimes || /\b[A-Z]{3}\b.*[-→>].*\b[A-Z]{3}\b/.test(text)) && !RENTERS.test(text)) {
    const body = text.replace(/\ble\s+\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?/i, '');
    const sides = body.split(/\s+-\s+|\s*->\s*|\s*→\s*/);
    if (sides.length >= 2) {
      const from = legOf((sides[0] ?? ''));
      const to = legOf(sides.slice(1).join(' '));
      const flightNo = /\b([A-Z]{2}\s?\d{2,4})\b/.exec(text.replace(/\b[A-Z]{3}\b/g, ''))?.[1]?.replace(/\s/, '');
      const mode: TransportMode = isTrain ? 'train' : isBus ? 'bus' : isBoat ? 'bateau' : 'avion';
      const ref2 = refOf(text);
      return { type: 'trajet', mode, from, to, ...(dates[0] ? { date: dates[0] } : {}), ...(flightNo ? { flightNo } : {}), ...(ref2 ? { bookingRef: ref2 } : {}) };
    }
  }

  // 2. Location de véhicule.
  if (RENTERS.test(text)) {
    const agency = (/\b(europcar|avis|hertz|sixt|budget|eldan|shlomo|enterprise|thrifty|alamo|getaround)\b/i.exec(text)?.[1] ?? 'location').toLowerCase().replace(/^./, (c) => c.toUpperCase());
    const noDates = text.replace(/\b(du|au|le)?\s*\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?/gi, ' ');
    const place = field(noDates, 'terminal prise en charge|prise en charge|agence|lieu') ?? ((t) => (t ? `Terminal ${t}` : undefined))(/\bterminal\s*(\w+)/i.exec(text)?.[1]);
    const bookingRef = refOf(text);
    const phone = phoneOf(text);
    return { type: 'location', agency, ...(dates[0] ? { from: dates[0] } : {}), ...(dates[1] ? { to: dates[1] } : {}), ...(place ? { place } : {}), ...(bookingRef ? { bookingRef } : {}), ...(phone ? { phone } : {}), ...(link ? { link } : {}) };
  }

  // 3. Hébergement : mot-clé, ou adresse suivie de « arrivée / départ / hôte ».
  const arrivalT = /\barriv[ée]e\s*:?\s*(\d{1,2})\s*[:h]\s*(\d{2})?/i.exec(text);
  const departT = /\bd[ée]part\s*:?\s*(\d{1,2})\s*[:h]\s*(\d{2})?/i.exec(text);
  const host = field(text, 'h[ôo]te|hote|host|propri[ée]taire');
  if (LODGING.test(text) || ((arrivalT || departT || host) && /\d+\s+\w+/.test(text))) {
    const parts = text.split(/\s*[_|]\s*/).map((p) => p.trim()).filter(Boolean);
    const addrPart = parts.find((p) => /\d+\s*,?\s+[A-Za-zÀ-ÿ]/.test(p) && !/\b(arriv|d[ée]part|tel|h[ôo]te|hote)\b/i.test(p)) ?? parts.find((p) => /,/.test(p) && !/\b(arriv|d[ée]part|tel)\b/i.test(p));
    const address = addrPart?.replace(/^(d[ée]part\s*:?\s*\d{1,2}[:h]\d{2}(:\d{2})?)\s*/i, '').trim();
    const city = address?.split(',').map((x) => x.trim()).slice(1).find((x) => x && !/^\d/.test(x));
    const kw = LODGING.exec(text)?.[1];
    const title = kw ? `${(kw[0] ?? '').toUpperCase()}${kw.slice(1)}${city ? ` ${city}` : ''}` : address ? `Hébergement ${city ?? address}` : 'Hébergement';
    const phone = phoneOf(text);
    const bookingRef = refOf(text);
    const cin = arrivalT ? time((arrivalT[1] ?? ''), arrivalT[2]) : undefined;
    const cout = departT ? time((departT[1] ?? ''), departT[2]) : undefined;
    const checkOut = dates[1] ?? (dates[0] && nights ? addDays(dates[0], nights) : undefined);
    return {
      type: 'hebergement',
      title,
      ...(address ? { address } : {}),
      ...(city ? { city } : {}),
      ...(dates[0] ? { checkIn: dates[0] } : {}),
      ...(checkOut ? { checkOut } : {}),
      ...(cin ? { checkInTime: cin } : {}),
      ...(cout ? { checkOutTime: cout } : {}),
      ...(host ? { host: host.replace(/\btel\b.*$/i, '').trim() } : {}),
      ...(phone ? { phone } : {}),
      ...(link ? { link } : {}),
      ...(bookingRef ? { bookingRef } : {}),
    };
  }

  // 4. Événement important (mariage, shabbat…) ou ligne horodatée.
  const addr = /\(?\s*adresse[^:]*:\s*([^)]+)\)?/i.exec(text)?.[1]?.trim();
  const hm = /^(\d{1,2})\s*[:h]\s*(\d{2})?\s*[-–]?\s*/.exec(text);
  if (IMPORTANT.test(text) || hm) {
    const title = text
      .replace(/\(?\s*adresse.*$/i, '')
      .replace(/^(\d{1,2})\s*[:h]\s*(\d{2})?\s*[-–]?\s*/, '')
      .replace(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|sam|dim)\.?\s+(?=\d)/gi, '')
      .replace(/\b(le\s+)?\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?/g, '')
      .replace(/\s*-\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const t = hm ? time((hm[1] ?? ''), hm[2]) : undefined;
    return {
      type: 'evenement',
      title: title || text,
      kind: guessKind(text),
      important: IMPORTANT.test(text),
      ...(dates[0] ? { date: dates[0] } : {}),
      ...(dates[1] ? { endDate: dates[1] } : {}),
      ...(t ? { time: t } : {}),
      ...(addr ? { address: addr } : {}),
    };
  }

  // 5. Étape : « Netanya 6 nuits », « Jérusalem du 03/08 au 07/08 », « -> Jerusalem ».
  const name = text
    .replace(/\b(du|au|le|nuits?|\d{1,2}\s*nuits?)\b/gi, ' ')
    .replace(/\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b/g, ' ')
    .replace(/\b\d{1,2}(er)?\s+(janv\w*|f[ée]vr\w*|mars|avr\w*|mai|juin|juil\w*|ao[uû]t|sept\w*|oct\w*|nov\w*|d[ée]c\w*)\.?(\s+\d{4})?/gi, ' ')
    .replace(/^\s*(->|→)\s*/, '')
    .replace(/[(),_-]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || /\d{3,}/.test(name)) return null;
  const departure = dates[1] ?? (dates[0] && nights !== undefined ? addDays(dates[0], nights) : undefined);
  return {
    type: 'etape',
    name: name.slice(0, 80),
    ...(dates[0] ? { arrival: dates[0] } : {}),
    ...(departure ? { departure } : {}),
    ...(nights !== undefined ? { nights } : {}),
  };
}

/** Plusieurs lignes collées d'un coup (depuis un tableur, un e-mail…). */
export function parseLines(text: string, ref: ISODate): ParseLine[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 100)
    .map((line) => ({ line, proposal: parseLine(line, ref) }));
}

const fr = (d?: ISODate) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const MODE_LABEL: Record<TransportMode, string> = { avion: 'Vol', train: 'Train', voiture: 'Voiture', bus: 'Bus', bateau: 'Bateau', taxi: 'Taxi', marche: 'Marche' };

/** Ce qui a été compris, en une ligne lisible, pour l'aperçu avant création. */
export function describe(p: Proposal): { label: string; detail: string } {
  switch (p.type) {
    case 'etape':
      return { label: 'Étape', detail: [p.name, p.arrival && `du ${fr(p.arrival)}`, p.departure && `au ${fr(p.departure)}`, !p.departure && p.nights !== undefined && `${p.nights} nuit(s)`].filter(Boolean).join(' ') };
    case 'hebergement':
      return {
        label: 'Hébergement',
        detail: [p.title, p.address && `· ${p.address}`, p.checkIn && `· du ${fr(p.checkIn)}`, p.checkOut && `au ${fr(p.checkOut)}`, p.checkInTime && `· arrivée ${p.checkInTime}`, p.checkOutTime && `· départ ${p.checkOutTime}`, p.host && `· hôte ${p.host}`, p.phone && `☎ ${p.phone}`, p.link && '· lien'].filter(Boolean).join(' '),
      };
    case 'trajet': {
      const leg = (l: Leg) => `${l.place}${l.terminal ? ` T${l.terminal}` : ''}${l.time ? ` ${l.time}` : ''}`;
      return { label: MODE_LABEL[p.mode], detail: [fr(p.date) || 'date ?', leg(p.from), '→', leg(p.to), p.flightNo && `· ${p.flightNo}`, p.bookingRef && `· réf. ${p.bookingRef}`].filter(Boolean).join(' ') };
    }
    case 'location':
      return { label: 'Location', detail: [p.agency, p.from && `du ${fr(p.from)}`, p.to && `au ${fr(p.to)}`, p.place && `· ${p.place}`, p.bookingRef && `· réf. ${p.bookingRef}`, p.phone && `☎ ${p.phone}`].filter(Boolean).join(' ') };
    case 'evenement':
      return { label: p.important ? 'Important' : 'Programme', detail: [p.title, p.date ? `· ${fr(p.date)}` : '· date ?', p.endDate && `→ ${fr(p.endDate)}`, p.time && `à ${p.time}`, p.address && `· ${p.address}`].filter(Boolean).join(' ') };
  }
}
