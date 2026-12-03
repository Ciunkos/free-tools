import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exceptionEvent, routeOf, MAX_PER_MINUTE } from '../edge/report.mjs';

test('a server error becomes a PostHog $exception, bounded in size and in number per minute', () => {
  const big = Object.assign(new Error('x'.repeat(2000)), { name: 'TypeError' });
  const e = exceptionEvent('phc_test', big, { route: 'page' }, 1_000_000);
  assert.equal(e.event, '$exception');
  assert.equal(e.properties.$exception_list[0].type, 'TypeError');
  assert.equal(e.properties.$exception_list[0].value.length, 500);
  assert.equal(e.properties.route, 'page');
  let n = 1;
  while (exceptionEvent('phc_test', big, {}, 1_000_100)) n += 1;
  assert.equal(n, MAX_PER_MINUTE);
  assert.ok(exceptionEvent('phc_test', big, {}, 1_061_000), 'a new minute, new reports');
});

test('a route is named, never its URL', () => {
  assert.equal(routeOf('/free-tools/send-files/room/AbC123/ws'), 'send-files-room');
  assert.equal(routeOf('/free-tools/send-files/nearby'), 'send-files-nearby');
  assert.equal(routeOf('/free-tools/white-screen'), 'page');
});
