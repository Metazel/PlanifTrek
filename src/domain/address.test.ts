import { describe, expect, it } from 'vitest';
import { addressVariants } from './address';

describe('variantes d’adresse', () => {
  it('adresse d’Airbnb : texte, structurée, sans numéro, ville', () => {
    const v = addressVariants('6 Yitzhak A. Cremieux St, jerusalem; israel');
    expect(v.map((x) => x.params)).toEqual([
      { q: '6 Yitzhak A. Cremieux St, jerusalem, israel' },
      { street: '6 Yitzhak A. Cremieux St', city: 'jerusalem', country: 'israel' },
      { q: 'Yitzhak A. Cremieux, jerusalem, israel' },
      { q: 'jerusalem, israel' },
    ]);
    expect(v.map((x) => x.approx)).toEqual([false, false, true, true]);
  });
  it('simple nom de ville : une seule variante ; vide : aucune', () => {
    expect(addressVariants('Jérusalem')).toHaveLength(1);
    expect(addressVariants(' ; ')).toEqual([]);
  });
});
