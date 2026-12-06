import { expect, test } from './fixtures';

/** Lignes copiées du tableur de voyage (août 2026), collées d'un coup dans la saisie en une phrase. */
const TABLEUR = `Avion MRS terminal 1 (10:00) - TLV teminal 3 (14:50) le 03/08/2026 El-Al booking code : X9HE4W vol LY322
Jerusalem du 03/08/2026 au 07/08/2026
16 Helets Street, Jerusalem _ arrivée : 16:00 _ hote : Uriel Tel : 050 111 2222
Netanya du 07/08/2026 au 10/08/2026
Mariage 08/08/2026 (adresse : salle X)
ceci n'est pas compréhensible 123456
Retour avion TLV terminal 3 (05:25) - MRS terminal 1 (08:50) le 10/08/2026`;

test('saisie en une phrase : coller des lignes de tableur, vérifier, créer en une fois', async ({ page, context }) => {
  const queries: string[] = [];
  await context.route('https://nominatim.openstreetmap.org/**', (r) => {
    queries.push(new URL(r.request().url()).searchParams.get('q') ?? '');
    return r.fulfill({ json: [{ lat: '31.77', lon: '35.21', name: 'Lieu', display_name: 'Lieu, Israël', address: { country_code: 'il' } }] });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Enregistrer mes voyages sur cet appareil' }).click();
  await page.getByLabel('Nom du voyage').fill('Israël août');
  await page.getByRole('button', { name: 'Créer' }).click();

  const bar = page.getByRole('region', { name: 'Ajouter en une phrase' });
  await bar.getByLabel('Une ou plusieurs lignes à ajouter au voyage').fill(TABLEUR);
  await bar.getByRole('button', { name: 'Analyser' }).click();
  await expect(bar.getByRole('checkbox')).toHaveCount(6);
  await expect(bar).toContainText('Vol — 03/08 Marseille T1 10:00 → Tel Aviv T3 14:50 · LY322 · réf. X9HE4W');
  await expect(bar).toContainText('Hébergement — Hébergement Jerusalem · 16 Helets Street, Jerusalem');
  await expect(bar).toContainText('Non compris');
  // On écarte le mariage avant de créer.
  await bar.getByRole('checkbox', { name: /Mariage/ }).uncheck();
  await bar.getByRole('button', { name: 'Créer (5)' }).click();

  await expect(bar.getByRole('status')).toContainText('✓ Trajet Marseille (MRS) → Tel Aviv (TLV) le 2026-08-03');
  await expect(bar.getByRole('status')).toContainText('📍 Placé(s) sur la carte');
  const syn = page.getByRole('region', { name: /3 août → 10 août/ });
  await expect(syn).toContainText('Trajets réservés 1/5');
  const rows = page.getByRole('list', { name: 'Tableau du voyage, un jour par ligne' }).locator(':scope > li');
  await expect(rows).toHaveCount(8);
  await expect(rows.first()).toContainText('Hébergement Jerusalem');
  // Confidentialité : aucune adresse d'hébergement n'est envoyée au service de recherche.
  expect(queries.join(' ')).not.toContain('Helets');

});
