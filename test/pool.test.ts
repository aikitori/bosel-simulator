import { describe, expect, it } from 'vitest';
import { POOL, Pool } from '../src/game/pool';
import { mulberry32 } from '../src/random';

/** Sichtbare Breite im Hochformat und Rand wie in Kescher.ts. */
const WIDTH = 1.3;
const LIM = 0.5;
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/**
 * Simulierter Spieler: fischt an der zuletzt gesehenen Blasenstelle, `react` Sekunden danach und mit
 * `aim` Metern Zielstreuung. `patient` wartet, bis zwei Schübe nah beieinander lagen (kein Faulgas).
 */
function rate(react: number, aim: number, patient: boolean, n = 2000): number {
  let won = 0;
  for (let g = 0; g < n; g++) {
    const r = mulberry32(g * 7919 + 1);
    const pool = new Pool(WIDTH, LIM, mulberry32(g + 1));
    // Stelle, an der man die Kugel untergehen sah
    let last = { x: pool.x, z: pool.z };
    let at = patient ? Infinity : POOL.escape + 0.2;
    let target = last;
    let tries = POOL.tries;
    let busy = 0;
    for (let t = 0; t < POOL.time && tries > 0; t += 1 / 60) {
      const seen = pool.step(1 / 60);
      if (seen) {
        // der Spieler sieht nur die einzelnen, gestreuten Blasen und schätzt ihre Mitte
        const blur = (seen.spread * 0.7) / Math.sqrt(seen.n);
        const b = { x: seen.x + gauss(r) * blur * 0.7, z: seen.z + gauss(r) * blur * 0.7 };
        const close = Math.hypot(b.x - last.x, b.z - last.z) < 0.4;
        last = b;
        if (!patient || close || t > POOL.time - 4) {
          target = b;
          at = Math.max(busy, t + react);
        }
      }
      if (t < at) continue;
      at = Infinity;
      busy = t + 0.85;
      if (pool.dip(target.x + gauss(r) * aim, target.z + gauss(r) * aim) === 'caught') {
        won++;
        break;
      }
      tries--;
    }
  }
  return won / n;
}

describe('Kescher-Schwierigkeit', () => {
  const hasty = rate(0.7, 0.06, false);
  const good = rate(0.45, 0.03, true);

  it('ist fordernd, aber machbar', () => {
    expect(hasty).toBeGreaterThan(0.25);
    expect(hasty).toBeLessThan(0.5);
    expect(good).toBeGreaterThan(hasty);
    expect(good).toBeLessThan(0.75);
  });

  it('die Kugel bleibt im sichtbaren Graben', () => {
    const p = new Pool(WIDTH, LIM, mulberry32(3));
    for (let i = 0; i < 3000; i++) {
      p.step(1 / 60);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(WIDTH * 0.38 + 1e-9);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(LIM + 1e-9);
    }
  });
});
