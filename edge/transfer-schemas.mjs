/* send-files: what the Worker accepts from browsers and from the relay provider, checked with zod at the edge. */
import * as z from 'zod/mini';

const id43 = z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/));
const session = z.string().check(z.regex(/^[A-Za-z0-9_-]{22}$/));

/** A browser's first message on its line: the room's proof, who it is, and (when back) what it had. */
export const Hello = z.object({
  t: z.literal('hello'),
  proof: id43,
  session,
  host: z.boolean(),
  device: z.string().check(z.maxLength(60)),
  epoch: z.optional(z.string().check(z.maxLength(64))),
  last: z.optional(z.number().check(z.gte(0)))
});

/** Asking the room for relay credentials, or (with `allow`) to reserve the bytes of a transfer about to be relayed:
    the proof again (the room checks it) and the session asking. */
export const RelayAsk = z.object({
  proof: id43,
  session,
  allow: z.optional(z.int().check(z.gte(1), z.lte(Number.MAX_SAFE_INTEGER)))
});

const url = z.string().check(z.regex(/^(stun|stuns|turn|turns):[^\s]{1,300}$/));
const server = z.object({ urls: z.union([url, z.array(url).check(z.maxLength(12))]), username: z.optional(z.string().check(z.maxLength(500))), credential: z.optional(z.string().check(z.maxLength(500))) });
/** Cloudflare Realtime's answer: iceServers as one object or a list (negotium's turn.go takes both). */
export const RelayAnswer = z.object({ iceServers: z.union([server, z.array(server).check(z.minLength(1), z.maxLength(6))]) });

/** A page's first message in the Nearby lobby: a random id for this page, a made-up name, its kind of device. */
export const NearbyHello = z.object({
  t: z.literal('hello'),
  id: session,
  name: z.string().check(z.minLength(1), z.maxLength(40)),
  device: z.string().check(z.maxLength(60)),
  kind: z.enum(['phone', 'tablet', 'computer']),
  visible: z.boolean()
});
