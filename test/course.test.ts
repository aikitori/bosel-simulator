import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../src/geo';
import { absorbShort, buildCourse, DITCH, VERGE, type Course, type RawRoute } from '../src/osm/course';

const origin = { lat: 53.4, lon: 7.5 };
const raw = (points: Vec2[], halfWidth = 2.9): RawRoute => ({
  points,
  halfWidth: points.slice(1).map(() => halfWidth),
  surface: points.slice(1).map(() => 'asphalt'),
  roadside: points.slice(1).map(() => 'ditch'),
});

/** Kein Randstreifen darf rückwärts laufen – sonst faltet sich das Straßenband. */
function folds(c: Course): number {
  let n = 0;
  for (const side of [1, -1]) {
    const edge = c.points.map((p, i) => {
      const a = c.points[Math.max(0, i - 1)];
      const b = c.points[Math.min(c.points.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      const off = side * (c.halfWidth[i] + VERGE + DITCH);
      return { x: p.x - ((b.y - a.y) / l) * off, y: p.y + ((b.x - a.x) / l) * off };
    });
    for (let i = 1; i < edge.length; i++) {
      const [p, q] = [c.points[i - 1], c.points[i]];
      if ((edge[i].x - edge[i - 1].x) * (q.x - p.x) + (edge[i].y - edge[i - 1].y) * (q.y - p.y) < 0) n++;
    }
  }
  return n;
}

describe('Streckenverlauf an Kreuzungen', () => {
  const at = (deg: number): Vec2 => ({ x: 100 + 100 * Math.cos((deg * Math.PI) / 180), y: 100 * Math.sin((deg * Math.PI) / 180) });

  it.each([45, 90, 120, 135])('biegt um %i° ab, ohne dass sich der Rand faltet', (deg) => {
    const c = buildCourse('T', origin, raw([{ x: 0, y: 0 }, { x: 100, y: 0 }, at(deg)]));
    expect(folds(c)).toBe(0);
    // Anfang und Ende bleiben, die Ecke wird nur wenig abgekürzt
    expect(c.points[0]).toEqual({ x: 0, y: 0 });
    const apex = Math.min(...c.points.map((p) => Math.hypot(p.x - 100, p.y)));
    expect(apex).toBeLessThan(18);
  });

  it('glättet versetzte Einmündungen', () => {
    const c = buildCourse('T', origin, raw([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 6 }, { x: 200, y: 6 }]));
    expect(folds(c)).toBe(0);
  });

  it.each([5, 12, 40])('schneidet einen Stichweg von %i m in die Seitenstraße heraus', (len) => {
    const c = buildCourse('T', origin, raw([{ x: 0, y: 0 }, { x: 101, y: 0 }, { x: 101, y: len }, { x: 101, y: 0 }, { x: 200, y: 0 }]));
    expect(folds(c)).toBe(0);
    expect(Math.max(...c.points.map((p) => p.y))).toBeLessThan(2.5);
    expect(c.length).toBeLessThan(206);
  });

  it('behält eine lange Wendestrecke', () => {
    const c = buildCourse('T', origin, raw([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 0, y: 0 }]));
    expect(c.length).toBeGreaterThan(580);
  });

  it('übernimmt Belag, Rand und Breite einer Querstraße nicht', () => {
    const r = raw([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 108, y: 0 }, { x: 200, y: 0 }], 2.3);
    r.halfWidth[1] = 1;
    r.surface[1] = 'dirt';
    r.roadside[1] = 'town';
    const c = buildCourse('T', origin, r);
    expect(new Set(c.surface)).toEqual(new Set(['asphalt']));
    expect(new Set(c.roadside)).toEqual(new Set(['ditch']));
    expect(Math.min(...c.halfWidth)).toBeCloseTo(2.3);
  });

  it('behält echte Wechsel und die Länge', () => {
    expect(absorbShort([1, 1, 1, 1, 2, 3, 3, 3], 3)).toEqual([1, 1, 1, 1, 1, 3, 3, 3]);
    expect(absorbShort([1, 2], 5)).toHaveLength(2);
  });
});
