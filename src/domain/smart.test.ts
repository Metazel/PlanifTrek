import { describe, expect, it } from 'vitest';
import { findDates, parseLine, parseLines } from './smart';

/** Cas de test tirés du tableur de voyage de David (août 2026). */
const REF = '2026-12-06';

describe('dates', () => {
  it('formats français, avec ou sans année, plages', () => {
    expect(findDates('03/08/2026', REF)).toEqual(['2026-08-03']);
    expect(findDates('du 03/08 au 07/08', REF)).toEqual(['2027-08-03', '2027-08-07']);
    expect(findDates('du 10 au 13 août', '2026-06-01')).toEqual(['2026-08-10', '2026-08-13']);
    expect(findDates('ven 13/08/2026 - sam 14/08/2026', REF)).toEqual(['2026-08-13', '2026-08-14']);
    expect(findDates('17 août 2026', REF)).toEqual(['2026-08-17']);
    expect(findDates('31/02', REF)).toEqual([]);
  });
});

describe('lignes du tableur', () => {
  it('vol aller : aéroports, terminaux, heures, date', () => {
    expect(parseLine('Avion MRS terminal 1 (10:00) - TLV teminal 3 (14:50) le 03/08/2026', REF)).toEqual({
      type: 'trajet',
      mode: 'avion',
      date: '2026-08-03',
      from: { place: 'Marseille', code: 'MRS', terminal: '1', time: '10:00' },
      to: { place: 'Tel Aviv', code: 'TLV', terminal: '3', time: '14:50' },
    });
  });
  it('vol retour avec compagnie, code de réservation et numéro de vol', () => {
    const p = parseLine('Retour avion TLV terminal 3 (05:25) - MRS terminal 1 (08:50) le 22/08/2026 El-Al booking code : X9HE4W vol LY321', REF);
    expect(p).toMatchObject({ type: 'trajet', mode: 'avion', date: '2026-08-22', from: { code: 'TLV', terminal: '3', time: '05:25' }, to: { code: 'MRS', time: '08:50' }, flightNo: 'LY321', bookingRef: 'X9HE4W' });
  });
  it('hébergement Airbnb : adresse, heure d’arrivée, hôte, téléphone, lien', () => {
    expect(parseLine('16 Helets Street, Jerusalem _ arrivée : 16:00 _hote : Uriel Tel : 050 123 4567 https://www.airbnb.fr/trips/v1/1831505', REF)).toEqual({
      type: 'hebergement',
      title: 'Hébergement Jerusalem',
      address: '16 Helets Street, Jerusalem',
      city: 'Jerusalem',
      checkInTime: '16:00',
      host: 'Uriel',
      phone: '050 123 4567',
      link: 'https://www.airbnb.fr/trips/v1/1831505',
    });
  });
  it('hôtel avec heure de départ et dates', () => {
    expect(parseLine('Hôtel Départ 11:00 _ Bareket 36, Arad, 89067, Israël du 07/08/2026 au 09/08/2026', REF)).toMatchObject({
      type: 'hebergement',
      title: 'Hôtel Arad',
      address: 'Bareket 36, Arad, 89067, Israël du 07/08/2026 au 09/08/2026',
      checkOutTime: '11:00',
      checkIn: '2026-08-07',
      checkOut: '2026-08-09',
    });
  });
  it('location de voiture : loueur, référence, lieu, téléphone, dates', () => {
    expect(parseLine('EuropCar _ reservation : AB12345 _ terminal prise en charge : 3 _ Numero tel: 03 555 1234 du 03/08/2026 au 22/08/2026', REF)).toEqual({
      type: 'location',
      agency: 'Europcar',
      from: '2026-08-03',
      to: '2026-08-22',
      place: '3',
      bookingRef: 'AB12345',
      phone: '03 555 1234',
    });
  });
  it('événements importants sur un ou deux jours, avec adresse', () => {
    expect(parseLine('Shabbat Kalah ven 13/08/2026 - sam 14/08/2026 (adresse : 12 rue X)', REF)).toEqual({
      type: 'evenement',
      title: 'Shabbat Kalah',
      kind: 'evenement',
      important: true,
      date: '2026-08-13',
      endDate: '2026-08-14',
      address: '12 rue X',
    });
    expect(parseLine('Mariage 17/08/2026 (adresse synagogue : xxx / salle : yyy)', REF)).toMatchObject({ type: 'evenement', title: 'Mariage', important: true, date: '2026-08-17' });
  });
  it('étapes : dates ou nombre de nuits, flèche de transition', () => {
    expect(parseLine('Jerusalem du 03/08/2026 au 07/08/2026', REF)).toEqual({ type: 'etape', name: 'Jerusalem', arrival: '2026-08-03', departure: '2026-08-07' });
    expect(parseLine('Netanya 6 nuits', REF)).toEqual({ type: 'etape', name: 'Netanya', nights: 6 });
    expect(parseLine('-> Jerusalem', REF)).toEqual({ type: 'etape', name: 'Jerusalem' });
    expect(parseLine('Ein Bokek le 07/08/2026 2 nuits', REF)).toEqual({ type: 'etape', name: 'Ein Bokek', arrival: '2026-08-07', departure: '2026-08-09', nights: 2 });
  });
  it('ligne horodatée simple ; ligne vide ; collage de plusieurs lignes', () => {
    expect(parseLine('20h dîner chez Avi', REF)).toMatchObject({ type: 'evenement', title: 'dîner chez Avi', kind: 'repas', time: '20:00', important: false });
    expect(parseLine(' ', REF)).toBeNull();
    const many = parseLines('Netanya 6 nuits\n\nMariage 17/08/2026\n12345678', REF);
    expect(many.map((l) => l.proposal?.type ?? null)).toEqual(['etape', 'evenement', null]);
  });
});
