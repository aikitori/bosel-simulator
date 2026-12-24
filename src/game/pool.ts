/**
 * Spiellogik des Kescher-Minispiels ohne Darstellung: wo die versunkene Kugel hinrollt, wann und
 * wo Blasen aufsteigen, ob ein Kescherzug trifft. Abgestimmt mit simulierten Spielern
 * (test/pool.test.ts). Längen in Metern, Graben entlang x, Mitte bei z = 0.
 */

export const POOL = {
  /** So lange (s) ist die Kugel nach dem Untergehen auf und davon, erst dann darf gefischt werden. */
  escape: 2.2,
  /** Tempofaktor währenddessen – wo sie unterging, liegt sie nicht mehr. */
  dash: 3,
  /** Zeit (s) und Versuche. */
  time: 14,
  tries: 3,
  /** Rolltempo der versunkenen Kugel, Anteil der sichtbaren Breite je Sekunde. */
  drift: 0.09,
  /** Alle so viele Sekunden (von, bis) schlägt die Kugel eine neue Richtung ein. */
  turn: [1.6, 3.2],
  /** Abstand zwischen zwei Blasenschüben (von, bis). */
  bubbles: [1.7, 2.9],
  /** Streuung der Blasen um die Kugel. */
  spread: 0.16,
  /** So lange (s) brauchen Blasen nach oben – sie zeigen, wo die Kugel eben noch war. */
  lag: 0.6,
  /** Anteil der Blasenschübe, die nur Faulgas an anderer Stelle sind. */
  decoy: 0.4,
  /** Größter Abstand Kugel–Ringmitte für einen Fang. */
  reach: 0.12,
};

export type Bubbles = { x: number; z: number; n: number; spread: number };
export type Dip = 'caught' | 'near' | 'warm' | 'cold';

export class Pool {
  x: number;
  z: number;
  vx = 0;
  vz = 0;
  /** 0 = schwimmt noch sichtbar, 1 = am Grund. */
  sink = 0;
  /** Zeit seit Beginn. */
  age = 0;
  private turnIn = 0;
  private bubbleIn = POOL.escape - 1;

  /** `width` = sichtbare Breite, `lim` = größter Abstand der Kugel von der Grabenmitte. */
  constructor(
    private readonly width: number,
    private readonly lim: number,
    private readonly rand: () => number,
  ) {
    this.x = width * (rand() - 0.5) * 0.5;
    this.z = (rand() - 0.5) * lim * 1.4;
    this.turnAround();
  }

  private between([a, b]: number[]): number {
    return a + (b - a) * this.rand();
  }

  private turnAround(): void {
    // überwiegend längs im Graben, mal hierhin, mal dorthin
    const speed = this.width * POOL.drift * (0.7 + this.rand() * 0.6);
    const angle = (this.rand() - 0.5) * 1.6;
    this.vx = Math.cos(angle) * speed * (this.rand() < 0.5 ? -1 : 1);
    this.vz = Math.sin(angle) * speed;
    this.turnIn = this.between(POOL.turn);
  }

  /** Einen Zeitschritt weiter; liefert Blasen, wenn gerade welche aufsteigen. */
  step(dt: number): Bubbles | undefined {
    this.age += dt;
    this.sink = Math.min(1, this.sink + dt / 1.1);
    const k = this.sink * this.sink * (this.age < POOL.escape ? POOL.dash : 1);
    this.x += this.vx * dt * k;
    this.z += this.vz * dt * k;
    if (Math.abs(this.z) > this.lim) {
      this.vz = -Math.sign(this.z) * Math.abs(this.vz);
      this.z = Math.sign(this.z) * this.lim;
    }
    const edge = this.width * 0.38;
    if (Math.abs(this.x) > edge) {
      this.vx = -Math.sign(this.x) * Math.abs(this.vx);
      this.x = Math.sign(this.x) * edge;
    }
    if (this.sink < 1) return undefined;
    if ((this.turnIn -= dt) <= 0) this.turnAround();
    if ((this.bubbleIn -= dt) > 0) return undefined;
    this.bubbleIn = this.between(POOL.bubbles);
    const n = 2 + Math.floor(this.rand() * 3);
    if (this.rand() < POOL.decoy) {
      return { x: (this.rand() * 2 - 1) * edge, z: (this.rand() * 2 - 1) * this.lim, n, spread: 0.06 };
    }
    return { x: this.x - this.vx * POOL.lag, z: this.z - this.vz * POOL.lag, n, spread: POOL.spread };
  }

  /** Darf schon gefischt werden? */
  get ready(): boolean {
    return this.age >= POOL.escape;
  }

  /** Kescher eintauchen. */
  dip(x: number, z: number): Dip {
    const d = Math.hypot(this.x - x, this.z - z);
    if (d < POOL.reach) return 'caught';
    // Der Kescherzug schreckt die Kugel auf: sie rollt woanders hin
    this.turnAround();
    return d < 0.28 ? 'near' : d < 0.55 ? 'warm' : 'cold';
  }
}
