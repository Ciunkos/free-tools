/* send-files: when a connection between two browsers is started over, and how. A port of negotium's
   web/src/domain/call-retry.ts. Pure, so the rules can be tested without a network. */
import { backoff } from './signal.mjs';

/** How long a connection always gets to come up: finding a path takes a few seconds, more through a relay. */
const FLOOR_MS = 10_000;

/** After this many tries in a row the connection is left for the person to start over by hand. */
export const MAX_TRIES = 12;

/** The pause before starting over after `tries` earlier tries: ten seconds plus a random wait that grows with each. */
export function pauseBefore(tries, random = Math.random) {
  return FLOOR_MS + backoff(Math.max(0, tries), random, 1_000);
}

/**
 * From the second start-over on, go through the relay only, when there is one: on networks where direct paths half
 * work, a connection can look possible forever and never carry anything, and the relay gets through.
 */
export function throughRelayOnly(tries, hasRelay) {
  return hasRelay && tries >= 2;
}

/**
 * Whether to start the connection over now.
 * @param {{ connected: boolean, since: number, now: number, pause: number, tries: number, polite: boolean }} link
 *   since: when this try began (or the link was last seen healthy); polite: the side that waits a little longer, so
 *   the two do not both start over at once.
 */
export function shouldStartOver(link) {
  if (link.connected) return false;
  if (link.tries >= MAX_TRIES) return false;
  const grace = link.polite ? 5_000 : 0;
  return link.now - link.since > link.pause + grace;
}
