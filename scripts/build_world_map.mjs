// Builds src/world-map.json from @svg-maps/world with coordinates rounded to 1 decimal
// (the map is drawn ~350 px wide, so sub-pixel detail is wasted bytes).
// Map data: @svg-maps/world (CC BY 4.0, based on MapSVG). Run: node scripts/build_world_map.mjs
import { writeFileSync } from 'node:fs';
import world from '@svg-maps/world';

const round = (d) => d.replace(/-?\d*\.\d+(e-?\d+)?/gi, (n) => {
  const r = Math.round(Number(n) * 10) / 10;
  return Object.is(r, -0) ? '0' : String(r);
});
const out = {
  viewBox: world.viewBox,
  locations: world.locations.map((l) => ({ id: l.id, name: l.name, path: round(l.path) })),
};
writeFileSync(new URL('../src/world-map.json', import.meta.url), JSON.stringify(out));
console.log('locations', out.locations.length, 'bytes', JSON.stringify(out).length);
