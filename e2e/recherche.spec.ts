import { expect, test } from './fixtures';

test('adresse introuvable telle quelle : variantes essayées, position approchée ; corriger le texte relance proprement', async ({ page, context }) => {
  const calls: string[] = [];
  await context.route('https://nominatim.openstreetmap.org/**', (r) => {
    const u = new URL(r.request().url());
    calls.push(u.searchParams.get('q') ?? `street=${u.searchParams.get('street')}`);
    const json = u.searchParams.get('q') === 'Yitzhak A. Cremieux, jerusalem, israel'
      ? [{ lat: '31.7651', lon: '35.2181', name: 'Rehov Yitshak Kremieux', display_name: 'Rehov Yitshak Kremieux, Jérusalem, Israël', address: { country_code: 'il' } }]
      : [];
    return r.fulfill({ json });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Enregistrer mes voyages sur cet appareil' }).click();
  await page.getByRole('button', { name: "Charger l'exemple" }).click();
  await page.getByRole('button', { name: '✎ Détail & carte' }).click();
  const jer = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Jérusalem/ }) }).first();
  await jer.getByRole('button', { name: 'Modifier Hôtel à Jérusalem' }).click();
  const title = jer.getByLabel('Titre');

  await title.fill('xxzz introuvable');
  await jer.getByRole('button', { name: /Chercher le lieu/ }).click();
  await expect(jer.getByText(/Aucun lieu trouvé/)).toBeVisible();
  // Corriger le texte efface l'ancien résultat et permet une nouvelle recherche.
  await title.fill('6 Yitzhak A. Cremieux St, jerusalem; israel');
  await expect(jer.getByText(/Aucun lieu trouvé/)).toHaveCount(0);
  await jer.getByRole('button', { name: /Chercher le lieu/ }).click();
  await expect(jer.getByText(/position approchée d’après « Yitzhak A. Cremieux, jerusalem, israel »/)).toBeVisible({ timeout: 10_000 });
  await jer.getByRole('button', { name: /Rehov Yitshak Kremieux/ }).click();
  await expect(jer.getByText('✓ placé sur la carte')).toBeVisible();
  expect(calls.slice(-3)).toEqual(['6 Yitzhak A. Cremieux St, jerusalem, israel', 'street=6 Yitzhak A. Cremieux St', 'Yitzhak A. Cremieux, jerusalem, israel']);
});
