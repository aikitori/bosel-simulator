import { dist, type Vec2 } from '../geo';
import { DITCH, pointAt, project, STEP, VERGE, type Branch, type Course, type Surface, type Tree } from './course';

/**
 * Einmündende Seitenstraßen („Stiche“): aus den Straßen der Karte herausgesucht, sichtbar und
 * bespielbar. Die Kugel darf hineinrollen; weiter geht es von dort, gezählt wird bis zur Einmündung.
 */

/** So weit wird eine Seitenstraße angelegt (Meter). */
const MAX_LENGTH = 80;
/** Kürzere Stummel lohnen nicht. */
const MIN_LENGTH = 10;
/** So nah an der Route gilt ein Straßenpunkt als Teil der Route (Kartenkacheln sind auf 0,4 m gerundet). */
const ON_ROUTE = 1.5;
/** Aufweitung der Einmündung (Meter je Seite) und wie weit sie in die Seitenstraße reicht. */
const FLARE = 2.5;
const FLARE_LENGTH = 6;

export interface SideRoad {
  line: Vec2[];
  halfWidth: number;
  surface: Surface;
  /** Fuß- und Pfadwege: nur anlegen, wenn die Route selbst hineingeführt hat. */
  minor: boolean;
}

export interface Spur {
  line: Vec2[];
  halfWidth: number;
  surface: Surface;
}

/** Nächster Punkt auf einer Linie: Abstand mit Vorzeichen (links positiv), Weg und Segment. */
function onLine(line: Vec2[], p: Vec2): { d: number; t: number; idx: number; f: number } {
  let best = { d: Infinity, t: 0, idx: 0, f: 0 };
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const ex = line[i + 1].x - a.x;
    const ey = line[i + 1].y - a.y;
    const len = Math.hypot(ex, ey) || 1e-9;
    const f = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (len * len)));
    const d = Math.hypot(p.x - a.x - ex * f, p.y - a.y - ey * f);
    if (d < Math.abs(best.d)) best = { d: ex * (p.y - a.y) - ey * (p.x - a.x) < 0 ? -d : d, t: along + f * len, idx: i, f };
    along += len;
  }
  return best;
}

function sample(line: Vec2[], step = STEP): Vec2[] {
  const out = [line[0]];
  let carry = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const len = dist(a, b);
    let t = step - carry;
    for (; t <= len; t += step) out.push({ x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len });
    carry = len - (t - step);
  }
  if (dist(out[out.length - 1], line[line.length - 1]) > 0.3) out.push(line[line.length - 1]);
  return out;
}

/** Seitenstraße von der Mittellinie der Strecke aus aufbauen; `undefined`, wenn sie nur nebenher läuft. */
export function makeBranch(course: Course, arm: Vec2[], halfWidth: number, surface: Surface): Branch | undefined {
  const foot = project(course, arm[0]);
  // bis zum ersten Punkt außerhalb der Fahrbahn gerade von der Mittellinie aus
  const outside = arm.findIndex((p) => Math.abs(project(course, p, foot.idx).d) > course.halfWidth[foot.idx]);
  if (outside < 0) return undefined;
  const raw = sample([foot.foot, ...arm.slice(outside)]);
  const points: Vec2[] = [];
  const widths: number[] = [];
  let left = false;
  for (const [i, p] of raw.entries()) {
    if (i * STEP > MAX_LENGTH) break;
    const pr = project(course, p);
    const beyond = Math.abs(pr.d) - course.halfWidth[pr.idx];
    if (beyond > VERGE + DITCH + 2) left = true;
    // läuft lange neben der Strecke her oder kommt wieder zurück
    else if (!left && i * STEP > 24) return undefined;
    else if (left && beyond < VERGE + DITCH) break;
    points.push(p);
    const k = 1 - Math.max(0, Math.min(1, beyond / FLARE_LENGTH));
    widths.push(halfWidth + (left ? 0 : FLARE * k * k));
  }
  if (!left || (points.length - 1) * STEP < MIN_LENGTH) return undefined;
  return { s: foot.s, idx: foot.idx, points, halfWidth: widths, surface };
}

/** Straße am Ende geradeaus mit der nächsten verbinden (Kartenkacheln zerlegen Straßen in Stücke). */
function extend(line: Vec2[], roads: SideRoad[]): Vec2[] {
  const out = line.slice();
  let len = 0;
  for (let i = 1; i < out.length; i++) len += dist(out[i - 1], out[i]);
  for (let round = 0; round < 6 && len < MAX_LENGTH; round++) {
    const end = out[out.length - 1];
    const before = out[out.length - 2];
    const heading = Math.atan2(end.y - before.y, end.x - before.x);
    let best: Vec2[] | undefined;
    let bestTurn = Math.PI / 3;
    for (const r of roads) {
      if (r.minor) continue;
      for (const l of [r.line, r.line.slice().reverse()]) {
        if (dist(l[0], end) > 1) continue;
        const next = l.find((p) => dist(p, end) > 1);
        if (!next) continue;
        const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(next.y - end.y, next.x - end.x) - heading), Math.cos(Math.atan2(next.y - end.y, next.x - end.x) - heading)));
        if (turn < bestTurn) {
          bestTurn = turn;
          best = l.filter((p) => dist(p, end) > 0.5);
        }
      }
    }
    if (!best) break;
    for (const p of best) {
      len += dist(out[out.length - 1], p);
      out.push(p);
    }
  }
  return out;
}

/**
 * Seitenstraßen einer Strecke: jede Straße, die die Route verlässt. `route` ist die Route vor dem
 * Glätten (liegt genau auf den Straßen), `spurs` sind die herausgeschnittenen Abstecher.
 */
export function findBranches(course: Course, route: Vec2[], roads: SideRoad[], spurs: Spur[]): Branch[] {
  // Routenpunkte (alle 2 m) in einem 5-m-Raster, damit nur Nachbarn geprüft werden
  const grid = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / 5);
  route.forEach((p, i) => {
    const key = `${cell(p.x)},${cell(p.y)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  const onRoute = (p: Vec2) => {
    for (let i = -1; i < 2; i++) {
      for (let j = -1; j < 2; j++) {
        for (const k of grid.get(`${cell(p.x) + i},${cell(p.y) + j}`) ?? []) {
          if (Math.abs(onLine(route.slice(Math.max(0, k - 1), k + 2), p).d) < ON_ROUTE) return true;
        }
      }
    }
    return false;
  };
  const near = (b: Branch, p: Vec2) => Math.abs(onLine(b.points, p).d) < 3;

  const found: Branch[] = [];
  const add = (b: Branch | undefined) => {
    if (!b) return;
    // Doppelte: Kacheln überlappen sich am Rand
    const probe = b.points[Math.min(6, b.points.length - 1)];
    const same = found.findIndex((o) => Math.abs(o.s - b.s) < 8 && near(o, probe));
    if (same < 0) found.push(b);
    else if (found[same].points.length < b.points.length) found[same] = b;
  };
  for (const r of roads) {
    if (r.line.length < 2) continue;
    const pts = sample(r.line, 1);
    const on = pts.map(onRoute);
    pts.forEach((_, i) => {
      if (!on[i]) return;
      for (const dir of [1, -1]) {
        if (i + dir < 0 || i + dir >= pts.length || on[i + dir]) continue;
        const arm = [pts[i]];
        let k = i + dir;
        for (; k >= 0 && k < pts.length && !on[k] && arm.length <= MAX_LENGTH + 10; k += dir) arm.push(pts[k]);
        const atEnd = k < 0 || k >= pts.length;
        const b = makeBranch(course, atEnd ? extend(arm, roads) : arm, r.halfWidth, r.surface);
        if (!b || (r.minor && !spurs.some((s) => near(b, s.line[s.line.length - 1])))) continue;
        add(b);
      }
    });
  }
  // Abstecher der Route, zu denen keine Straße in der Karte steht
  for (const s of spurs) {
    if (found.some((b) => near(b, s.line[s.line.length - 1]))) continue;
    add(makeBranch(course, s.line, s.halfWidth, s.surface));
  }
  return found.sort((a, b) => a.s - b.s);
}

export interface BranchPos {
  branch: Branch;
  /** Weg ab der Mittellinie der Strecke. */
  t: number;
  /** Seitlicher Abstand, positiv = links beim Hineinfahren. */
  d: number;
  hw: number;
  /** Richtung in die Seitenstraße hinein. */
  dir: Vec2;
  foot: Vec2;
}

/** Nächstgelegene Seitenstraße an einer Stelle, bis `margin` Meter neben ihrem Rand. */
export function branchAt(course: Course, p: Vec2, idx: number, margin: number): BranchPos | undefined {
  let best: BranchPos | undefined;
  for (const b of course.branches ?? []) {
    if (Math.abs(b.idx - idx) > 60) continue;
    const l = onLine(b.points, p);
    if (l.t <= 0) continue; // andere Seite der Strecke
    const hw = b.halfWidth[l.idx] + (b.halfWidth[l.idx + 1] - b.halfWidth[l.idx]) * l.f;
    const over = Math.abs(l.d) - hw;
    if (over > margin || (best && over >= Math.abs(best.d) - best.hw)) continue;
    const [a, c] = [b.points[l.idx], b.points[l.idx + 1]];
    const len = dist(a, c) || 1;
    best = {
      branch: b,
      t: l.t,
      d: l.d,
      hw,
      dir: { x: (c.x - a.x) / len, y: (c.y - a.y) / len },
      foot: { x: a.x + (c.x - a.x) * l.f, y: a.y + (c.y - a.y) * l.f },
    };
  }
  return best;
}

/** Wurfrichtung aus einer Seitenstraße: zurück zur Einmündung und dann der Strecke nach. */
export function headingOut(course: Course, p: Vec2, at: BranchPos, ahead = 12): Vec2 {
  let target: Vec2;
  if (at.t < ahead) target = pointAt(course, at.branch.s + ahead - at.t).p;
  else {
    const i = Math.floor((at.t - ahead) / STEP);
    target = at.branch.points[Math.min(i, at.branch.points.length - 1)];
  }
  const l = dist(p, target) || 1;
  return { x: (target.x - p.x) / l, y: (target.y - p.y) / l };
}

const mouths = new WeakMap<Course, { left: number[]; right: number[] }>();

/**
 * Wie weit der Randstreifen (Graben, Bordstein) an Punkt `idx` für eine Einmündung offen ist:
 * 1 = ganz überfahrbar, 0 = normaler Rand. `side` +1 = links.
 */
export function mouthAt(course: Course, idx: number, side: number): number {
  let m = mouths.get(course);
  if (!m) {
    m = { left: course.points.map(() => 0), right: course.points.map(() => 0) };
    for (const b of course.branches ?? []) {
      for (let i = Math.max(0, b.idx - 20); i <= Math.min(course.points.length - 1, b.idx + 20); i++) {
        const a = course.points[Math.max(0, i - 1)];
        const c = course.points[Math.min(course.points.length - 1, i + 1)];
        const len = dist(a, c) || 1;
        for (const [sd, arr] of [[1, m.left], [-1, m.right]] as const) {
          for (const o of [0.3, 1, VERGE + 0.5, VERGE + DITCH]) {
            const off = sd * (course.halfWidth[i] + o);
            const p = { x: course.points[i].x - ((c.y - a.y) / len) * off, y: course.points[i].y + ((c.x - a.x) / len) * off };
            const l = onLine(b.points, p);
            if (l.t <= 0) continue; // andere Seite der Strecke
            const gap = Math.abs(l.d) - b.halfWidth[l.idx];
            arr[i] = Math.max(arr[i], Math.min(1, 1 - (gap - 1) / 3));
          }
        }
      }
    }
    mouths.set(course, m);
  }
  return (side > 0 ? m.left : m.right)[idx];
}

/** Bäume und Hecken, die auf Seitenstraßen stünden, weglassen. */
export function clearBranches(branches: Branch[], trees: Tree[], hedges: Vec2[][]): { trees: Tree[]; hedges: Vec2[][] } {
  const free = (p: Vec2, margin: number) =>
    branches.every((b) => dist(b.points[0], p) > MAX_LENGTH + 20 || Math.abs(onLine(b.points, p).d) > b.halfWidth[b.halfWidth.length - 1] + margin);
  const cut: Vec2[][] = [];
  for (const h of hedges) {
    if (h.length < 2) continue;
    let run: Vec2[] = [];
    let blocked = false;
    for (const p of sample(h)) {
      if (free(p, 1.2)) run.push(p);
      else {
        blocked = true;
        if (run.length > 1) cut.push([run[0], ...run.slice(1)]);
        run = [];
      }
    }
    if (!blocked) cut.push(h);
    else if (run.length > 1) cut.push(run);
  }
  return { trees: trees.filter((t) => free(t.p, 2)), hedges: cut };
}
