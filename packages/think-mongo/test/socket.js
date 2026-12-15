const {test} = require('node:test');
const assert = require('node:assert/strict');
const {MongoClient} = require('mongodb');
const Socket = require('../lib/socket');

function mockConnect(t) {
  return t.mock.method(MongoClient.prototype, 'connect', async function() {
    return this;
  });
}

test('multi-host seeds, escaped credentials and the legacy database are decoded once', async t => {
  mockConnect(t);
  const socket = new Socket({
    host: ['a.example.org', 'b.example.org', 'c.example.org'],
    port: [27017, 27018],
    database: 'waline%2Dprod',
    user: 'user%40example.org',
    password: 'test:/?#%+@ password',
    options: {replicaSet: 'rs0', authSource: 'admin', ssl: 'TRUE', retryWrites: 'False'}
  });
  t.after(() => socket.close());
  const client = await socket.getConnection();
  assert.deepEqual(client.options.hosts.map(String), [
    'a.example.org:27017', 'b.example.org:27018', 'c.example.org:27017'
  ]);
  assert.equal(client.options.credentials.username, 'user@example.org');
  assert.equal(client.options.credentials.password, 'test:/?#%+@ password');
  assert.equal(client.options.credentials.source, 'admin');
  assert.equal(client.options.replicaSet, 'rs0');
  assert.equal(client.options.tls, true);
  assert.equal(client.options.retryWrites, false);
  assert.equal(client.options.directConnection, false);
  assert.equal(await socket.autoRelease(db => db.databaseName), 'waline-prod');
});

test('legacy scalar ports and obsolete client options', async t => {
  mockConnect(t);
  const socket = new Socket({
    host: ['::1', 'localhost'],
    port: '27019',
    database: 'think_db',
    options: {
      keepAlive: 'true', autoReconnect: true, useUnifiedTopology: true,
      ssl: 'true', sslValidate: 'false', serverSelectionTimeoutMS: '12000'
    }
  });
  t.after(() => socket.close());
  const {options} = await socket.getConnection();
  assert.deepEqual(options.hosts.map(String), ['[::1]:27019', 'localhost:27019']);
  assert.equal(options.rejectUnauthorized, false);
  assert.equal(options.serverSelectionTimeoutMS, 12000);
});

test('preserves direct single-host connections and explicit discovery settings', async t => {
  mockConnect(t);
  for (const [options, direct] of [
    [{}, true], [{directConnection: false}, false], [{replicaSet: 'rs0'}, false]
  ]) {
    const socket = new Socket({database: 'think_db', options});
    t.after(() => socket.close());
    assert.equal((await socket.getConnection()).options.directConnection, direct);
  }
});

test('pool sizes respect connectionLimit, poolSize, maxPoolSize and minimums', async t => {
  mockConnect(t);
  for (const [config, expected] of [
    [{}, 5],
    [{connectionLimit: 10, options: {poolSize: 20, maxPoolSize: 15}}, 10],
    [{options: {maxPoolSize: 15}}, 15],
    [{options: {poolSize: '20', maxPoolSize: 15}}, 20],
    [{options: {minPoolSize: 10}}, 100],
    [{uri: 'mongodb://localhost/think_db?minpoolsize=10'}, 100]
  ]) {
    const socket = new Socket({database: 'think_db', ...config});
    t.after(() => socket.close());
    const {options} = await socket.getConnection();
    assert.equal(options.maxPoolSize, expected);
    assert.ok(options.maxPoolSize >= options.minPoolSize);
  }
});

test('URI options take precedence, with a separate application database', async t => {
  mockConnect(t);
  const socket = new Socket({
    uri: 'mongodb+srv://user:pass@cluster.example.org/source?maxPoolSize=11&connectTimeoutMS=8000',
    database: 'target',
    options: {maxPoolSize: 3}
  });
  t.after(() => socket.close());
  const client = await socket.getConnection();
  assert.equal(client.options.credentials.source, 'source');
  assert.equal(client.options.maxPoolSize, 11);
  assert.equal(client.options.connectTimeoutMS, 8000);
  assert.equal(await socket.autoRelease(db => db.databaseName), 'target');
});

test('requires a valid database before starting a connection', async t => {
  const connect = mockConnect(t);
  for (const path of [
    '', '/', '/?authSource=admin', '/.', '/%2e%2e', '/ ', '/%20', '/%09', '/%C2%A0',
    '/%00', '/old\nnew', '/old/%2e%2e/new'
  ]) {
    const socket = new Socket({uri: 'mongodb://localhost' + path});
    await assert.rejects(socket.getConnection(), /database name/);
  }
  await assert.rejects(new Socket({database: '  '}).getConnection(), /database name/);
  assert.equal(connect.mock.callCount(), 0);
  const socket = new Socket({uri: 'mongodb://localhost/test'});
  t.after(() => socket.close());
  assert.equal(await socket.autoRelease(db => db.databaseName), 'test');
});

test('a synchronous configuration error does not leave a pending connection', async t => {
  const connect = mockConnect(t);
  const socket = new Socket({database: 'think_db', port: -1});
  await assert.rejects(socket.getConnection(), /port/);
  await assert.rejects(socket.getConnection(), /port/);
  assert.equal(connect.mock.callCount(), 0);
  await socket.close();
});

test('shares one pending attempt and closes failed clients before allowing retries', async t => {
  const error = new Error('connection failed');
  const connect = mockConnect(t);
  connect.mock.mockImplementationOnce(async () => {
    throw error;
  });
  const close = t.mock.method(MongoClient.prototype, 'close');
  const logs = [];
  const config = {
    uri: 'mongodb://example:password@localhost/think_db',
    logConnect: true,
    logger: message => logs.push(message)
  };
  const socket = Socket.getInstance(config);
  const first = socket.getConnection();
  assert.equal(first, Socket.getInstance({...config}).getConnection());
  await assert.rejects(first, err => err === error);
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 1);

  const client = await socket.getConnection();
  await socket.release(client);
  assert.equal(await socket.getConnection(), client);
  assert.equal(connect.mock.callCount(), 2);
  assert.ok(logs.length);
  assert.doesNotMatch(logs.join(' '), /password/);
  await socket.close(client);
  assert.equal(close.mock.callCount(), 2);
  assert.notEqual(await socket.getConnection(), client);
  await socket.close();
});

test('cache eviction waits for active operations and closes the client once', async t => {
  mockConnect(t);
  const socket = Socket.getInstance({database: 'tenant0'});
  const client = await socket.getConnection();
  const close = t.mock.method(client, 'close');
  const resume = Promise.withResolvers();
  const operation = socket.autoRelease(async () => {
    await resume.promise;
    throw new Error('operation failed');
  });
  for (let i = 1; i <= 10; i++) {
    Socket.getInstance({database: 'tenant' + i});
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(close.mock.callCount(), 0);
  const closing = socket.close();
  resume.resolve();
  await assert.rejects(operation, /operation failed/);
  await closing;
  assert.equal(close.mock.callCount(), 1);
});
