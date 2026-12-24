import type { Outcome, Spot } from './physics';

/**
 * Spielstand eines Boßel-Duells: zwei Mannschaften, jede mit eigener Kugel. Wer mit weniger
 * Würfen ins Ziel kommt, gewinnt.
 */

export type Order = 'alternate' | 'behind';

export interface TeamSetup {
  name: string;
  color: string;
  players: string[];
}

export interface TeamState {
  setup: TeamSetup;
  s: number;
  d: number;
  /** Kugel liegt in einer Seitenstraße. */
  at?: Spot['at'];
  throws: number;
  nextPlayer: number;
  finished: boolean;
  ditches: number;
  penalties: number;
  longest: number;
}

export interface ThrowRecord {
  team: number;
  player: string;
  gained: number;
  outcome: Outcome;
}

export interface Match {
  teams: [TeamState, TeamState];
  order: Order;
  current: number;
  history: ThrowRecord[];
}

export function newMatch(teams: [TeamSetup, TeamSetup], order: Order): Match {
  const team = (setup: TeamSetup): TeamState => ({
    setup,
    s: 0,
    d: 0,
    throws: 0,
    nextPlayer: 0,
    finished: false,
    ditches: 0,
    penalties: 0,
    longest: 0,
  });
  return { teams: [team(teams[0]), team(teams[1])], order, current: 0, history: [] };
}

export function currentPlayer(m: Match): string {
  const t = m.teams[m.current];
  const players = t.setup.players.length ? t.setup.players : [t.setup.name];
  return players[t.nextPlayer % players.length];
}

/**
 * Vorbei, wenn beide im Ziel sind – oder wenn die Mannschaft, die noch unterwegs ist, schon so
 * viele Würfe hat wie die andere bis ins Ziel brauchte: Gewinnen kann sie dann nicht mehr.
 */
export function isOver(m: Match): boolean {
  const [a, b] = m.teams;
  if (a.finished && b.finished) return true;
  if (a.finished) return b.throws >= a.throws;
  if (b.finished) return a.throws >= b.throws;
  return false;
}

/** Vorzeitig entschieden: eine Mannschaft hat das Ziel nicht mehr erreichen müssen. */
export function decidedEarly(m: Match): boolean {
  return isOver(m) && !m.teams.every((t) => t.finished);
}

/** Trägt einen Wurf ein und bestimmt, wer als Nächstes dran ist. */
export function recordThrow(m: Match, rest: Spot, gained: number, outcome: Outcome): void {
  const t = m.teams[m.current];
  m.history.push({ team: m.current, player: currentPlayer(m), gained, outcome });
  t.throws++;
  t.nextPlayer++;
  t.s = rest.s;
  t.d = rest.d;
  t.at = rest.at;
  if (outcome === 'ditch' || outcome === 'bank' || outcome === 'out') t.ditches++;
  t.longest = Math.max(t.longest, gained);
  if (outcome === 'finish') t.finished = true;
  m.current = nextTeam(m);
}

function nextTeam(m: Match): number {
  const [a, b] = m.teams;
  if (a.finished && b.finished) return m.current;
  if (a.finished) return 1;
  if (b.finished) return 0;
  if (m.order === 'alternate') return 1 - m.current;
  // Traditionell: wer hinten liegt, wirft; bei Gleichstand die andere Mannschaft
  if (a.s === b.s) return 1 - m.current;
  return a.s < b.s ? 0 : 1;
}

/** Strafwurf, z. B. wenn die Kugel nicht aus dem Graben gefischt wurde. */
export function addPenalty(m: Match, team: number): void {
  m.teams[team].throws++;
  m.teams[team].penalties++;
}

/** Sieger-Index oder `null` bei Gleichstand. */
export function winner(m: Match): number | null {
  const [a, b] = m.teams;
  if (a.finished !== b.finished) return a.finished ? 0 : 1;
  if (a.throws === b.throws) return null;
  return a.throws < b.throws ? 0 : 1;
}
