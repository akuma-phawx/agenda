/**
 * Country flags from the `flag-icons` library (SVG, 4:3).
 * Locations are still stored as flag emoji (🇳🇱) so old data and backups keep working;
 * they are only *drawn* with the SVGs. Anything that isn't a flag (a city name) is shown as text.
 */
import countries from 'flag-icons/country.json';

// code -> built asset URL. Each SVG is its own file, fetched (and cached by the service worker) on first use.
const files = import.meta.glob('/node_modules/flag-icons/flags/4x3/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const URLS: Record<string, string> = {};
for (const [path, url] of Object.entries(files)) URLS[path.slice(path.lastIndexOf('/') + 1, -4)] = url;

/** Built URL of a country's flag SVG ('nl' → …/nl.svg), if there is one. */
export const flagUrl = (code: string): string | undefined => URLS[code];

export type Country = { code: string; name: string };
/** Real countries (ISO 3166), A–Z. */
export const COUNTRIES: Country[] = (countries as { code: string; name: string; iso: boolean }[])
  .filter((c) => c.iso && URLS[c.code])
  .map((c) => ({ code: c.code, name: c.name }))
  .sort((a, b) => a.name.localeCompare(b.name));
const NAMES = new Map(COUNTRIES.map((c) => [c.code, c.name]));

const A = 0x1f1e6;
/** '🇳🇱' -> 'nl', anything else -> null */
export const emojiToCode = (s: string): string | null => {
  const cps = [...s.trim()].map((c) => c.codePointAt(0)!);
  if (cps.length !== 2 || cps.some((c) => c < A || c > A + 25)) return null;
  return cps.map((c) => String.fromCharCode(c - A + 97)).join('');
};
/** 'nl' -> '🇳🇱' */
export const codeToEmoji = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map((c) => A + c.charCodeAt(0) - 65));

export const countryName = (loc: string) => {
  const code = emojiToCode(loc);
  return code ? NAMES.get(code) ?? code.toUpperCase() : loc;
};

export function Flag({ loc, size = 'md' }: { loc: string; size?: 'sm' | 'md' | 'lg' }) {
  if (!loc) return null;
  const code = emojiToCode(loc);
  if (code && URLS[code]) {
    return <img className={`flag flag-${size}`} src={URLS[code]} alt={NAMES.get(code) ?? code} title={NAMES.get(code) ?? code} loading="lazy" decoding="async" />;
  }
  return <span className={`loc-text loc-${size}`}>{loc}</span>;
}

// ---- travel: countries by code, with continent ----
export type Place = { code: string; name: string; continent: string };
/** ISO countries plus the UK nations (England, Scotland, Wales, Northern Ireland), A–Z. */
export const PLACES: Place[] = (countries as { code: string; name: string; iso: boolean; continent?: string }[])
  .filter((c) => (c.iso || c.code.startsWith('gb-')) && URLS[c.code] && c.continent)
  .map((c) => ({ code: c.code, name: c.code === 'va' ? 'Vatican' : c.code === 'us' ? 'United States' : c.name, continent: c.continent! }))
  .sort((a, b) => a.name.localeCompare(b.name));
const PLACE = new Map(PLACES.map((p) => [p.code, p]));
export const placeName = (code: string) => PLACE.get(code)?.name ?? code.toUpperCase();
export const placeContinent = (code: string) => PLACE.get(code)?.continent ?? 'Other';
/** Emoji used for an agenda day's location (UK nations use 🇬🇧). */
export const placeEmoji = (code: string) => codeToEmoji(code.startsWith('gb-') ? 'gb' : code.slice(0, 2));

export function FlagCode({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' | 'lg' }) {
  const url = URLS[code];
  if (!url) return <span className={`loc-text loc-${size}`}>{code.toUpperCase()}</span>;
  return <img className={`flag flag-${size}`} src={url} alt={placeName(code)} title={placeName(code)} loading="lazy" decoding="async" />;
}
