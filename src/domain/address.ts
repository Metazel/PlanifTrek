/**
 * Variantes d'une adresse saisie librement, de la plus précise à la plus large, pour la recherche de lieu.
 * Ex. « 6 Yitzhak A. Cremieux St, jerusalem; israel » :
 *  1. texte nettoyé ; 2. recherche structurée rue / ville / pays ;
 *  3. rue sans numéro ni abréviation ; 4. ville et pays seulement (position approchée).
 */
export interface Variant {
  params: Record<string, string>;
  approx: boolean;
  label: string;
}

const ABBR = /\b(st|st\.|street|rd|road|ave|av|avenue|blvd|str|rue|rehov|rechov|derech)\b\.?/gi;

export function addressVariants(input: string): Variant[] {
  const clean = input.replace(/[;|/]+/g, ',').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/^,|,$/g, '').trim().slice(0, 120);
  if (clean.length < 2) return [];
  const parts = clean.split(', ').filter(Boolean);
  const out: Variant[] = [{ params: { q: clean }, approx: false, label: clean }];
  if (parts.length >= 2) {
    const [street = '', city = ''] = parts;
    const country = parts.length >= 3 ? (parts[parts.length - 1] ?? '') : '';
    out.push({ params: { street, city, ...(country ? { country } : {}) }, approx: false, label: [street, city, country].filter(Boolean).join(', ') });
    const bare = street.replace(/^\d+[a-z]?\s+/i, '').replace(ABBR, '').replace(/\s+/g, ' ').trim();
    if (bare && bare !== street) out.push({ params: { q: [bare, ...parts.slice(1)].join(', ') }, approx: true, label: [bare, ...parts.slice(1)].join(', ') });
    out.push({ params: { q: parts.slice(1).join(', ') }, approx: true, label: parts.slice(1).join(', ') });
  }
  const seen = new Set<string>();
  return out.filter((v) => {
    const k = JSON.stringify(v.params).toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  });
}
