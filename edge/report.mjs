/* Server errors to PostHog Error Tracking (the project the pages use, through its capture API). Bounded, as the
   spending policy asks: a few reports a minute per isolate, short messages, the route's name and never its URL (room
   paths carry ids), no request bodies. A failed report is dropped: reporting never breaks or slows an answer. */

export const MAX_PER_MINUTE = 5;
let windowStart = 0, sent = 0;

/** The route, not the URL: what kind of request it was. */
export const routeOf = (path) => (/\/send-files\/(signal|relay|room)\//.test(path) ? 'send-files-room' : /\/send-files\/nearby/.test(path) ? 'send-files-nearby' : /\/ph\//.test(path) ? 'posthog-proxy' : 'page');

/** The PostHog event for an error, or null when this isolate has sent its share this minute. */
export function exceptionEvent(token, error, props = {}, now = Date.now()) {
  if (now - windowStart > 60_000) { windowStart = now; sent = 0; }
  if (sent >= MAX_PER_MINUTE) return null;
  sent += 1;
  const type = String(error?.name || 'Error').slice(0, 80);
  const value = String(error?.message ?? error).slice(0, 500);
  return {
    api_key: token,
    event: '$exception',
    distinct_id: 'free-tools-worker',
    properties: {
      $exception_list: [{ type, value, mechanism: { handled: false, synthetic: false }, stacktrace: { type: 'raw', frames: [] } }],
      $exception_stack: String(error?.stack || '').slice(0, 2000),
      $process_person_profile: false,
      app: 'free-tools', side: 'worker', ...props
    }
  };
}

/** Sends a report in the background (ctx.waitUntil), when PostHog is configured. */
export function reportServerError(env, ctx, error, props) {
  try {
    if (!env.POSTHOG_PROJECT_TOKEN) return;
    const event = exceptionEvent(env.POSTHOG_PROJECT_TOKEN, error, props);
    if (!event) return;
    const host = env.POSTHOG_HOST || 'https://eu.i.posthog.com';
    const sending = fetch(host + '/i/v0/e/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event), signal: AbortSignal.timeout(5000) }).catch(() => {});
    ctx?.waitUntil?.(sending);
  } catch { /* never breaks an answer */ }
}
