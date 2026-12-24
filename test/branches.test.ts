import { describe, expect, it } from 'vitest';
import { simulateThrow, stand } from '../src/game/physics';
import type { Vec2 } from '../src/geo';
import { branchAt, clearBranches, findBranches, mouthAt, type SideRoad } from '../src/osm/branches';
import { buildCourse, type Course, type Roadside } from '../src/osm/course';

const main: Vec2[] = [{ x: 0, y: 0 }, { x: 0, y: 400 }];
const road = (line: Vec2[], minor = false): SideRoad => ({ line, halfWidth: 2.3, surface: 'asphalt', minor });
const course = (roads: SideRoad[], side: Roadside = 'ditch'): Course => {
  const c = buildCourse('T', { lat: 53, lon: 7 }, { points: main, halfWidth: [2.5], surface: ['asphalt'], roadside: [side] });
  return { ...c, branches: findBranches(c, c.points, roads, []) };
};
// Straße, die bei s = 60 schräg nach rechts (Osten) abgeht
const fork = [{ x: 0, y: 60 }, { x: 60, y: 120 }];

describe('Seitenstraßen finden', () => {
  it('legt Einmündungen an, bei Kreuzungen beide Arme', () => {
    const c = course([road(fork), road([{ x: -50, y: 200 }, { x: 50, y: 200 }])]);
    expect(c.branches!.map((b) => Math.round(b.s))).toEqual([61, 200, 200]);
  });

  it('lässt Parallelwege, Gehwege und Doppelte weg', () => {
    const c = course([
      road([{ x: 0, y: 100 }, { x: 5, y: 105 }, { x: 5, y: 300 }]),
      road([{ x: 0, y: 150 }, { x: 60, y: 150 }], true),
      road(fork),
      road(fork.slice().reverse()),
    ]);
    expect(c.branches).toHaveLength(1);
  });

  it('macht aus einem herausgeschnittenen Abstecher eine Seitenstraße', () => {
    const trace = { line: [] as Vec2[], spurs: [] };
    const c = buildCourse(
      'T',
      { lat: 53, lon: 7 },
      {
        points: [{ x: 0, y: 0 }, { x: 0, y: 101 }, { x: 30, y: 101 }, { x: 0, y: 101 }, { x: 0, y: 200 }],
        halfWidth: [2, 2, 2, 2],
        surface: ['asphalt', 'asphalt', 'asphalt', 'asphalt'],
        roadside: ['town', 'town', 'town', 'town'],
      },
      undefined,
      trace,
    );
    const b = findBranches(c, trace.line, [], trace.spurs);
    expect(b).toHaveLength(1);
    expect(b[0].points[b[0].points.length - 1].x).toBeGreaterThan(25);
  });

  it('hält Bäume und Hecken frei', () => {
    const c = course([road(fork)]);
    const r = clearBranches(c.branches!, [{ p: { x: 30, y: 90 }, kind: 'oak', scale: 1 }, { p: { x: 30, y: 60 }, kind: 'oak', scale: 1 }], [
      [{ x: 30, y: 60 }, { x: 30, y: 120 }],
    ]);
    expect(r.trees).toHaveLength(1);
    expect(r.hedges).toHaveLength(2);
  });
});

describe('Werfen an Seitenstraßen', () => {
  // vom Rand kurz vor der Gabelung genau in die Seitenstraße
  const into = (c: Course) => simulateThrow(c, { s: 58, d: 0 }, { yaw: -Math.PI / 4, power: 0 }, 3);

  it.each(['ditch', 'town'] as const)('Kugel rollt in die Seitenstraße und bleibt dort liegen (%s)', (side) => {
    const c = course([road(fork)], side);
    const r = into(c);
    expect(['road', 'verge']).toContain(r.outcome);
    expect(r.rest.at).toBeDefined();
    expect(r.rest.s).toBeCloseTo(60, -1);
    expect(r.gained).toBeLessThan(12);
    expect(branchAt(c, r.rest.p, c.branches![0].idx, 0)).toBeDefined();
    // ohne Seitenstraße wäre sie im Graben bzw. am Bordstein
    expect(into(course([], side)).rest.at).toBeUndefined();
  });

  it('von dort geht es zurück auf die Strecke', () => {
    const c = course([road(fork)]);
    let spot: ReturnType<typeof into>['rest'] = into(c).rest;
    expect(stand(c, spot).heading.x).toBeLessThan(0);
    for (let i = 0; i < 6 && spot.at; i++) spot = simulateThrow(c, spot, { yaw: 0, power: 0.1 }, i).rest;
    expect(spot.at).toBeUndefined();
    expect(spot.s).toBeGreaterThan(45);
  });

  it('aus der Seitenstraße reicht ein kurzer Wurf bis auf die Strecke', () => {
    const c = course([road([{ x: 0, y: 200 }, { x: 60, y: 200 }])]);
    const at = { p: { x: 14, y: 200 }, heading: { x: -1, y: 0 } };
    const r = simulateThrow(c, { s: 200, d: 0, at }, { yaw: 0, power: 0.07 }, 2);
    expect(r.outcome).toBe('road');
    expect(r.rest.at).toBeUndefined();
    expect(r.rest.s).toBeCloseTo(200, -1);
  });

  it('öffnet den Rand nur an der Einmündung', () => {
    const c = course([road([{ x: 0, y: 200 }, { x: 60, y: 200 }])]);
    expect(mouthAt(c, 100, -1)).toBe(1);
    expect(mouthAt(c, 100, 1)).toBe(0);
    expect(mouthAt(c, 85, -1)).toBe(0);
  });
});
