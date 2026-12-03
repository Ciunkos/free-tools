/* Copied verbatim into registered projects by scripts/install.mjs. Private RPC, no public budget endpoint. */
export class BudgetError extends Error {
  constructor(details = {}) { super('Paid work temporarily unavailable: ' + (details.reason || 'budget_unavailable')); this.name = 'BudgetError'; this.budget = true; Object.assign(this, details); }
}
export const isBudgetError = e => !!e?.budget || e?.name === 'BudgetError' || /Paid work temporarily unavailable:/.test(e?.message || '');
const fail = (env, details) => { const e = new BudgetError(details); env.__budgetFailures?.push(e); throw e; };
const timeout = (promise, ms) => {
  let timer; return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('cloud_deadline')), ms); })]).finally(() => clearTimeout(timer));
};
export async function reserveCloud(env, service, operation, id = crypto.randomUUID()) {
  if (!env.CLOUD_BUDGET) return fail(env, { reason: 'budget_unavailable' });
  let r; try { r = await timeout(env.CLOUD_BUDGET.reserve({ service, operation, id }), 5000); }
  catch { return fail(env, { reason: 'budget_unavailable' }); }
  if (!r.ok) return fail(env, r);
  return r;
}
export async function settleCloud(env, service, id, actual = null, cleanupConfirmed = true, usage) {
  // Settlement failure cannot refund a reservation. It is already durably charged.
  try { return await timeout(env.CLOUD_BUDGET.settle({ service, id, actual, cleanupConfirmed, usage }), 5000); }
  catch { return { ok: false, retained: true }; }
}
export async function paidCloud(env, service, operation, action, { ms = 120000, usageOf } = {}) {
  const r = await reserveCloud(env, service, operation);
  let deferred = false, usage;
  try {
    const result = await timeout(Promise.resolve().then(action), ms);
    const stream = result instanceof ReadableStream ? result : result instanceof Response && /event-stream/.test(result.headers.get('content-type') || '') ? result.body : null;
    if (stream) {
      deferred = true;
      const reader = stream.getReader(), decoder = new TextDecoder(); let tail = '', ended = false;
      const finish = async u => { if (!ended) { ended = true; await settleCloud(env, service, r.id, null, true, u); } };
      const wrapped = new ReadableStream({
        async pull(controller) {
          try {
            const chunk = await timeout(reader.read(), ms);
            if (chunk.done) {
              for (const line of tail.split('\n')) if (line.startsWith('data: ')) { try { const j=JSON.parse(line.slice(6)); if (j.usage) usage=j.usage; } catch {} }
              await finish(usage); controller.close();
            } else { tail = (tail + decoder.decode(chunk.value, {stream:true})).slice(-65536); controller.enqueue(chunk.value); }
          } catch (e) { await reader.cancel().catch(()=>{}); await finish(); controller.error(e); }
        },
        async cancel(reason) { await reader.cancel(reason).catch(()=>{}); await finish(); }
      });
      return result instanceof Response ? new Response(wrapped, {status:result.status,headers:result.headers}) : wrapped;
    }
    if (result instanceof Response && /application\/json/.test(result.headers.get('content-type') || '')) {
      // External SDK responses are small bounded model JSON; preserve the exact body for its parser.
      const text = await timeout(result.text(), ms);
      if (text.length <= 2 * 1024 * 1024) { try { usage=JSON.parse(text).usage; } catch {} }
      return new Response(text, {status:result.status,headers:result.headers});
    }
    usage = usageOf ? usageOf(result) : result?.usage; return result;
  } finally { if (!deferred) await settleCloud(env, service, r.id, null, true, usage); }
}
/* Retry-After only when the wait is known (daily/cycle limits). Unknown waits (service check, timeout, emergency)
   send no time, so clients say "try again later" instead of promising midnight. */
export function retryAfter(renews, now = Date.now()) {
  const t = Date.parse(renews || '');
  return Number.isFinite(t) && t > now ? String(Math.ceil((t - now) / 1000)) : null;
}
export function budgetResponse(e, request) {
  const pl = /(^|[,;-])pl\b/i.test(request.headers.get('Accept-Language') || '') || /\/.*(tlumacz|test-maila|walidator|widocznosc|oferta|testowanie|monitor-core|zatrudnij)/.test(new URL(request.url).pathname);
  const wait = retryAfter(e.renews);
  const msg = pl
    ? 'Narzędzie chwilowo niedostępne: osiągnięto limit kosztów lub trwa sprawdzanie usługi. ' + (wait ? 'Spróbuj ponownie po wskazanym czasie.' : 'Spróbuj ponownie później.') + ' Zapisane wyniki pozostają dostępne.'
    : 'This tool is temporarily unavailable because its spending limit was reached or a service check is in progress. ' + (wait ? 'Try again after the indicated time.' : 'Try again later.') + ' Saved results remain available.';
  return Response.json({ ok: false, blad: 'budzet', reason: e.reason, odnowienie: wait ? e.renews : null, message: msg }, { status: 429, headers: { ...(wait ? { 'Retry-After': wait } : {}), 'Cache-Control': 'no-store' } });
}
/* An application that already told the user about a budget refusal (partial results, its own 429) sets this header;
   the wrapper then keeps its response instead of replacing it. The header is removed before the response leaves. */
export const BUDGET_HANDLED = 'X-Cloud-Budget-Handled';
const bytes = x => new TextEncoder().encode(JSON.stringify(x)).length;
/* Models whose input schema has no max_tokens (Workers AI validates strictly: "Extra inputs are not permitted"). */
export const NO_MAX_TOKENS = /^@cf\/cloudflare\/clef(-flash)?$/;
function aiOperation(model, body) {
  return { kind: 'ai', model, inputBytes: bytes(body), maxTokens: body.max_tokens,
    toolUses: (body.tools || []).filter(t => /search|fetch/.test(t.type || '')).reduce((n,t) => n + (t.max_uses || 5), 0) };
}
/* AI Gateway responses can omit usage.server_tool_use; charge() then keeps the whole search reservation.
   Count searches from the response itself, but only when every web_search call has its result block.
   Error results count too (an upper bound); any mismatch leaves usage untouched, so the ceiling is retained. */
export function searchUsage(result, toolUses) {
  const u = result?.usage;
  if (!toolUses || !u || u.server_tool_use?.web_search_requests != null || !Array.isArray(result.content)) return result;
  const calls = result.content.filter(b => b?.type === 'server_tool_use' && b.name === 'web_search').length;
  const results = result.content.filter(b => b?.type === 'web_search_tool_result').length;
  if (calls !== results) return result;
  return { ...result, usage: { ...u, server_tool_use: { ...(u.server_tool_use || {}), web_search_requests: calls } } };
}
/* AI Gateway responses also omit cache_creation/cache_read tokens, so a cached Anthropic call reports only the
   uncached tail in input_tokens and would settle too low. When the request used cache_control and no cache field
   came back, settle the missing input as cache writes at one token per request byte (the reservation convention),
   an upper bound. Calls without cache_control report full input and stay as they are. */
export function cacheUsage(result, operation, body) {
  const u = result?.usage;
  if (!u || !/^anthropic\//.test(operation.model || '') || u.cache_creation_input_tokens != null || u.cache_read_input_tokens != null) return result;
  if (!JSON.stringify(body).includes('"cache_control"')) return result;
  const input = u.input_tokens ?? u.prompt_tokens;
  if (!Number.isSafeInteger(input) || input < 0) return result;
  return { ...result, usage: { ...u, cache_creation_input_tokens: Math.max(0, operation.inputBytes - input), cache_read_input_tokens: 0 } };
}
/* Usage for settlement only: the caller still gets the provider's response unchanged. */
export const gatewayUsage = (result, operation, body) => cacheUsage(searchUsage(result, operation.toolUses), operation, body)?.usage;
export function cloudFetch(env, service, fetchImpl = fetch) {
  return async (url, options = {}) => {
    const body = JSON.parse(options.body || '{}');
    const model = body.model?.startsWith('claude-') ? 'anthropic/' + body.model.replace(/-(\d+)-(\d+)$/, '-$1.$2') : service === 'translator' && body.model === 'speakleash/Bielik-11B-v3.0-Instruct:publicai' ? 'zdalny/bielik-11b' : body.model;
    delete body.fallbacks; // hidden fallback calls cannot bypass reservations
    const op = aiOperation(model, body); op.kind = service === 'translator' ? 'external' : 'ai';
    return paidCloud(env, service, op, () => fetchImpl(url, { ...options, body: JSON.stringify(body), signal: options.signal || AbortSignal.timeout(120000) }));
  };
}
export function guardedEnv(env, service, failures = []) {
  if (env.CLOUD_BUDGET_MOCK === '1' && (env.MODEL_MOCK || env.POMIAR_MOCK || env.MAIL_MOCK)) return env;
  const cache = new Map();
  const proxyEnv = new Proxy(env, { get(target, key) {
    if (key === '__budgetFailures') return failures;
    if (key === '__cloudService') return service;
    if (cache.has(key)) return cache.get(key);
    const binding = target[key];
    if (key === 'AI' && binding) {
      const proxy = new Proxy(binding, { get(t,k) {
        if (k !== 'run') return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
        return async (model, body, ...rest) => {
          /* Clef only scores questions (output_tokens is always 0) and its input schema rejects extra fields:
             max_tokens made every Clef call fail with 3030 from 26.10 to 2.11.2026. It still gets the 2000-token
             ceiling in the reservation, which must be bounded, but the provider never sees it. */
          const bezLimitu = NO_MAX_TOKENS.test(model);
          const payload = bezLimitu ? { ...body } : { ...body, max_tokens: body.max_tokens ?? 2000 };
          if (body.tools) payload.tools = body.tools.map(t => /search|fetch/.test(t.type || '') ? { ...t, max_uses: Math.min(5, t.max_uses || 5) } : t);
          const op = aiOperation(model, { ...payload, max_tokens: payload.max_tokens ?? 2000 });
          return paidCloud(proxyEnv, service, op, () => t.run(model, payload, ...rest), { usageOf: r => gatewayUsage(r, op, payload) });
        };
      } }); cache.set(key, proxy); return proxy;
    }
    // Service bindings are Fetchers with dynamic RPC method properties; they are not KV.
    // Probing put/get alone misidentifies RPC targets and wrapping methods can break RPC.
    if (binding && typeof binding.fetch === 'function') return binding;
    // Persistent writes are bounded and reserved. Reads keep working during a paid-work pause.
    if (binding && typeof binding.put === 'function' && typeof binding.get === 'function') {
      const proxy = new Proxy(binding, { get(t,k) {
        if (k !== 'put') return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
        return async (name, value, options = {}) => {
          const r2 = typeof t.head === 'function';
          const size = typeof value === 'string' ? new TextEncoder().encode(value).length : value?.byteLength;
          if (!Number.isSafeInteger(size) || size > 2 * 1024 * 1024) return fail(proxyEnv, { reason: 'unbounded_storage' });
          // Registered model artifacts are read-only in the live translator.
          return paidCloud(proxyEnv, service, { kind: r2 ? 'r2' : 'kv', bytes: size }, () => t.put(name, value, r2 ? options : { ...options, expirationTtl: Math.min(options.expirationTtl || 86400, 90 * 86400) }), { ms: 10000 });
        };
      } }); cache.set(key, proxy); return proxy;
    }
    return binding;
  } });
  return proxyEnv;
}
export function cloudBudget(app, service) {
  const result = { ...app };
  for (const event of ['fetch', 'scheduled', 'email']) {
    if (!app[event]) continue;
    result[event] = async (request, env, ctx) => {
      // Mock modes are confined to localhost by every application's dev route guards.
      const local = event === 'fetch' && ['localhost','127.0.0.1','[::1]'].includes(new URL(request.url).hostname);
      const mocks = env.MODEL_MOCK || env.POMIAR_MOCK || env.MAIL_MOCK;
      // Wrangler's assets router may rewrite localhost to the configured production route.
      // This flag is supplied only by test commands; deploy checks reject it in config/secrets.
      if ((local || env.CLOUD_BUDGET_MOCK === '1') && mocks || event !== 'fetch' && mocks && !env.CLOUD_BUDGET) return app[event](request, env, ctx);
      const failures = [], wrapped = guardedEnv(env, service, failures);
      try {
        if (event === 'scheduled') { const s = await env.CLOUD_BUDGET?.status(service); if (!s?.ok) return; }
        const response = await app[event](request, wrapped, ctx);
        if (event === 'fetch' && response?.headers?.has(BUDGET_HANDLED)) {
          const headers = new Headers(response.headers); headers.delete(BUDGET_HANDLED);
          return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
        }
        if (event === 'fetch' && failures.length) return budgetResponse(failures[0], request);
        if (event === 'email' && failures.length) request.setReject('Temporarily unavailable. Please try tomorrow.');
        return response;
      } catch (e) {
        if (!isBudgetError(e)) throw e;
        if (event === 'fetch') return budgetResponse(e, request);
        if (event === 'email') request.setReject('Temporarily unavailable. Please try tomorrow.');
      }
    };
  }
  return result;
}
