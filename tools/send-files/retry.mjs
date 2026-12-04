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
 * Whether a new try goes through the relay only, by the failures in a row since the connection last worked: from the
 * second on, every other try. On networks where direct paths half work, a connection can look possible forever and
 * never carry anything, and the relay gets through; the tries in between still look for a direct path, so one bad
 * minute does not leave two devices on one Wi-Fi on the slow relay for good.
 */
export function throughRelayOnly(fails, hasRelay) {
  return hasRelay && fails >= 2 && fails % 2 === 0;
}

/** A relayed link looks for a direct path again (in the background, the transfer goes on): this long after it came up,
    then every DIRECT_EVERY_MS, at most DIRECT_TRIES times. */
export const DIRECT_FIRST_MS = 10_000;
export const DIRECT_EVERY_MS = 60_000;
export const DIRECT_TRIES = 5;
export function lookForDirect({ relayed, since, now, tries }) {
  if (!relayed || tries >= DIRECT_TRIES) return false;
  return now - since >= (tries ? DIRECT_EVERY_MS : DIRECT_FIRST_MS);
}

/** A link that went from the relay to a direct path and then carried nothing for this long goes back to the relay. */
export const STALL_MS = 20_000;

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
