const assert = require('node:assert/strict');
const test = require('node:test');
const GlobalConfigCache = require('..');

test('Global Config cache stores encrypted values and removes them on invalidation', async t => {
  const items = new Map();
  t.mock.method(global, 'fetch', async(url, options) => {
    const endpoint = new URL(url);
    if (options.method === 'PATCH') {
      assert.equal(endpoint.pathname, '/v1/edge-config/ecfg_test/items');
      const [item] = JSON.parse(options.body).items;
      if (item.operation === 'delete') {
        items.delete(item.key);
      } else {
        assert.equal(item.operation, 'upsert');
        assert.doesNotMatch(options.body, /private-value/);
        items.set(item.key, item.value);
      }
      return Response.json({});
    }
    const value = items.get(endpoint.pathname.split('/').at(-1));
    if (value) return Response.json(value);
    return new Response(null, {status: 404, headers: {'x-edge-config-digest': 'test'}});
  });
  const adapter = new GlobalConfigCache({
    connection: 'https://global-config.vercel.com/ecfg_test?token=read-token',
    token: 'write-token',
    secret: 'test-key-at-least-16-characters',
    timeout: 60_000
  });
  assert.equal(await adapter.get('options'), undefined);
  await adapter.set('options', {jwt_secret: 'private-value'});
  assert.deepEqual(await adapter.get('options'), {jwt_secret: 'private-value'});
  await adapter.delete('options');
  assert.equal(await adapter.get('options'), undefined);
});
