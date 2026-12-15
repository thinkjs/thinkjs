/* global emit */
const {randomUUID} = require('node:crypto');
const {test, after, afterEach} = require('node:test');
const model = require('../lib/model');

const defaultTable = 'test';
const defaultOptions = {
  ...(process.env.THINK_MONGO_TEST_URI
    ? {uri: process.env.THINK_MONGO_TEST_URI}
    : {database: 'think_db'}),
  prefix: 'think_mongo_' + randomUUID() + '_',
  pagesize: 2
};
const noPageSizeOptions = {...defaultOptions, pagesize: null};

const manyData = [
  {name: 'thinkjs', version: '3.0', age: 1},
  {name: 'thinkjs', version: '2.0', age: 2},
  {name: 'thinkjs', version: '1.0', age: 3},
  {name: 'kobe', age: 37, version: 1},
  {name: 'lebron', age: 30, version: 1},
  {name: 'durant', age: 28, version: 1},
  {name: 'curry', age: 28, version: 1}
];

afterEach(async _ => {
  const m = new model(defaultTable, defaultOptions);
  await m.delete();
  await m.table('think').delete();
});

after(async () => {
  const socket = new model(defaultTable, defaultOptions).db().socket;
  try {
    await socket.autoRelease(async db => {
      for (const name of [defaultTable, 'think', 'tempCollection']) {
        await db.collection(defaultOptions.prefix + name).drop();
      }
    });
  } finally {
    await socket.close();
    await new model(defaultTable, noPageSizeOptions).db().socket.close();
  }
});

test('transaction', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.transaction(async session => {
    await m.add({name: 'thinkjs'});
  });
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 1);
});

test('model', async t => {
  const m = new model(defaultTable, defaultOptions);
  const ret = m.model('test');
  t.assert.strictEqual(ret.modelName, 'test');
});

test('add data', async t => {
  const m = new model(defaultTable, defaultOptions);
  const insertId = await m.add({name: 'thinkjs'});
  const row = await m.where({_id: insertId}).find();
  t.assert.ok(row._id instanceof model.ObjectID);
  t.assert.strictEqual(row._id.toHexString(), insertId);
});

test('addMany returns ordered string IDs usable in a BSON membership filter', async t => {
  const m = new model(defaultTable, defaultOptions);
  const ids = await m.addMany([{name: 'one'}, {name: 'two'}]);
  t.assert.strictEqual(ids.length, 2);
  t.assert.deepStrictEqual(m.db().lastInsertId, ids);
  const rows = await m.where({_id: {$in: ids.map(id => new model.ObjectID(id))}}).order('name').select();
  t.assert.deepStrictEqual(rows.map(row => row._id.toHexString()), ids);
});

test('where', async t => {
  const m = new model(defaultTable, defaultOptions);
  const data = {name: 'query data'};
  await m.add(data);
  const ret = await m.where(data).find();
  t.assert.strictEqual(ret.name, data.name);
});

test('where with empty', async t => {
  const m = new model(defaultTable, defaultOptions);
  const data = {name: 'query data'};
  await m.add(data);
  const ret = await m.where().find();
  t.assert.strictEqual(ret.name, data.name);
});

test('field', async t => {
  const m = new model(defaultTable, defaultOptions);
  const data = [
    {name: 'thinkjs', version: 3},
    {name: 'thinkjs', version: 2}
  ];
  await m.addMany(data);
  const ret = await m.field('version').select();
  t.assert.strictEqual(ret[0].name, undefined);
  t.assert.strictEqual(ret[1].version, 2);
});

test('field with empty', async t => {
  const m = new model(defaultTable, defaultOptions);
  const data = {name: 'thinkjs', version: 3};
  await m.add(data);
  const ret = await m.field().select();
  t.assert.strictEqual(ret[0].name, data.name);
});

test('limit', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.limit(1).select();
  t.assert.strictEqual(ret[0].version, manyData[0].version);
  t.assert.strictEqual(ret.length, 1);
});

test('limit without params', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.limit().select();
  t.assert.strictEqual(ret.length, manyData.length);
});

test('limit with array params', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.limit([1, 2]).select();
  t.assert.strictEqual(ret.length, 2);
});

test('limit with two params', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.limit([1], 2).select();
  t.assert.strictEqual(ret.length, 2);
});

test('limit with invalid offset and limit', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.limit('t', 'j').select();
  t.assert.strictEqual(ret.length, manyData.length);
});

test('page', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.page(1, 2).select();
  t.assert.strictEqual(ret.length, 2);
  t.assert.strictEqual(ret[0].version, manyData[0].version);
});

test('page without pagesize params', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.page([1, 2]).select();
  t.assert.strictEqual(ret.length, 2);
  t.assert.strictEqual(ret[0].version, manyData[0].version);
});

test('page with array params', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.page([1]).select();
  t.assert.strictEqual(ret.length, 2);
  t.assert.strictEqual(ret[0].version, manyData[0].version);
});

test('page with no params', async t => {
  const m = new model(defaultTable, noPageSizeOptions);
  await m.addMany(manyData);
  const ret = await m.page().select();
  t.assert.strictEqual(ret.length, manyData.length);
  t.assert.strictEqual(ret[0].version, manyData[0].version);
});

test('table', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.table('think').addMany(manyData);
  const ret = await m.table('think').select();
  t.assert.strictEqual(ret.length, manyData.length);
});

test('order', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.where({name: 'thinkjs'}).order('version ASC').select();
  t.assert.strictEqual(ret[0].version, '1.0');
});

test('order #2', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.group('name').select();
  t.assert.strictEqual(ret.length, manyData.length);
});

test('thenAdd with exist data', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  await m.thenAdd(manyData[0], manyData[0]);
  const ret = await m.select();
  t.assert.strictEqual(ret.length, manyData.length);
});

test('thenAdd with no-exist data', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  await m.thenAdd({name: 'harden'}, {name: 'harden'});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, manyData.length + 1);
});

test('thenUpdate with exist', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  await m.thenUpdate({age: 100}, manyData[0]);
  const ret = await m.select();
  t.assert.strictEqual(ret[0].age, 100);
});

test('thenUpdate with no-exist', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  await m.thenUpdate({name: 'harden'}, {name: 'harden'});
  const ret = await m.where({name: 'harden'}).find();
  t.assert.strictEqual(!!ret, true);
});

test('updateMany', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  await m.updateMany([{name: 'think'}]);
  const ret = await m.where({name: 'think'}).find();
  t.assert.strictEqual(!!ret, true);
});

test('update with no-exist', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const d = await m.where({name: 'kobe'}).find();
  const ret = await m.where({name: 'fake kobe'}).update({name: 'kobe bryant', _id: d._id}, true);
  t.assert.strictEqual(ret, 0);
});

test('update and delete return affected counts and respect limit(1)', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany([{n: 1}, {n: 1}, {n: 1}]);
  t.assert.strictEqual(await m.update({n: 1}), 0);
  t.assert.strictEqual(await m.limit(1).update({n: 2}), 1);
  t.assert.strictEqual(await m.update({n: 2}), 2);
  t.assert.strictEqual(await m.limit(1).delete(), 1);
  t.assert.strictEqual(await m.delete(), 2);
  t.assert.strictEqual(await m.delete(), 0);
});

test('count returns a scalar or raw groups for single and multiple keys', async t => {
  const m = new model(defaultTable, defaultOptions);
  t.assert.strictEqual(await m.count(), 0);
  await m.addMany([
    {url: '/a', status: 'active'},
    {url: '/b', status: 'waiting'},
    {url: '/a', status: 'active'},
    {url: '/b', status: 'active'}
  ]);
  t.assert.strictEqual(await m.count(), 4);
  const byUrl = await m.where({status: 'active'}).group(['url']).order('_id').count({raw: true});
  t.assert.deepStrictEqual(byUrl, [{_id: '/a', total: 2}, {_id: '/b', total: 1}]);
  const byStatus = await m.where({url: '/b'}).group(['url', 'status']).order('_id.status').count({raw: true});
  t.assert.deepStrictEqual(byStatus, [
    {_id: {url: '/b', status: 'active'}, total: 1},
    {_id: {url: '/b', status: 'waiting'}, total: 1}
  ]);
});

test('countSelect', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.page(1, 2).countSelect();
  t.assert.strictEqual(!!ret.currentPage, true);
});

test('countSelect with limit', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.countSelect({}, true);
  t.assert.strictEqual(!!ret.currentPage, true);
});

test('countSelect with limit #2', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  let ret = await m.countSelect({limit: [10, 2]}, true);
  t.assert.strictEqual(!!ret.currentPage, true);
  ret = await m.countSelect({limit: [10, 2]}, false);
  t.assert.strictEqual(!!ret.currentPage, true);
});

test('countSelect with limit #3', async t => {
  const m = new model(defaultTable, defaultOptions);
  const ret = await m.countSelect();
  t.assert.deepStrictEqual(ret.data, []);
});

test('increment', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.where({age: 1}).increment('age');
  t.assert.strictEqual(ret, 1);
  t.assert.strictEqual(await m.where({age: 2}).increment('age', 0), 2);
});

test('decrement', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.where({age: 3}).decrement('age');
  t.assert.strictEqual(ret, 1);
});

test('mapReduce', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  function map() {
    emit(this.age, 1);
  }
  function reduce(k, vals) {
    return vals.length;
  }
  const name = defaultOptions.prefix + 'tempCollection';
  const collection = await m.mapReduce(map, reduce, {out: {replace: name}});
  t.assert.strictEqual(collection.collectionName, name);
  const rows = await m.mapReduce(map, reduce, {out: {inline: 1}});
  t.assert.strictEqual(rows.find(row => row._id === 28).value, 2);
});

test('getIndex', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.getIndexes();
  t.assert.deepStrictEqual(!!ret, true);
});

test('sum', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.sum('age');
  const sum = manyData.reduce((s, i) => s + i.age, 0);
  t.assert.deepStrictEqual(ret, sum);
});

test('group sum', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.group('name').sum('age');
  const sum = manyData.filter(item => item.name === 'thinkjs').reduce((s, i) => s + i.age, 0);
  const thinkSum = ret.filter(item => item.group === 'thinkjs')[0].total;
  t.assert.deepStrictEqual(thinkSum, sum);
});

test('group sum #2', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.where({name: 'thinkjs'}).order('version ASC').group('name,version').sum('age');
  const think1Sum = ret.filter(item => item.group.name === 'thinkjs' && item.group.version === '3.0')[0].total;
  t.assert.deepStrictEqual(think1Sum, 1);
});

test('aggregate', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.aggregate({$unwind: '$tags'});
  t.assert.deepStrictEqual(ret, []);
  const rows = await m.aggregate([
    {$match: {name: 'thinkjs'}},
    {$group: {_id: '$name', total: {$sum: 1}}}
  ], {allowDiskUse: true});
  t.assert.deepStrictEqual(rows, [{_id: 'thinkjs', total: 3}]);
});

test('createIndex', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.createIndex('think');
  t.assert.deepStrictEqual(ret, 'think_1');
});

test('distinct', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.addMany(manyData);
  const ret = await m.distinct('name').select();
  const n = ret.filter(item => item === 'thinkjs').length;
  t.assert.strictEqual(n, 1);
});

test('transaction #2', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.transaction(async session => {
    await m.add({name: 'thinkjs'});
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 1);
});

test('transaction #3', async t => {
  const m = new model(defaultTable, defaultOptions);
  await m.transaction(async session => {
    await m.add({name: 'thinkjs'});
    throw Error('transaction failed');
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 0);
});

test('a rollback covers successive operations on the same model', async t => {
  const m = new model(defaultTable, defaultOptions);
  const failure = new Error('rollback');
  await t.assert.rejects(m.transaction(async () => {
    await m.add({name: 'first'});
    await m.add({name: 'second'});
    t.assert.strictEqual(await m.count(), 2);
    t.assert.deepStrictEqual(await m.aggregate([{$count: 'total'}]), [{total: 2}]);
    throw failure;
  }), error => error === failure);
  t.assert.strictEqual(await m.count(), 0);
});

test('batch updates are sequential in a transaction and deferred work leaves the session', async t => {
  const m = new model(defaultTable, defaultOptions);
  const ids = await m.addMany([{name: 'first'}, {name: 'second'}]);
  const resume = Promise.withResolvers();
  let deferred;
  let busy = false;
  m.beforeUpdate = async data => {
    t.assert.strictEqual(busy, false);
    busy = true;
    await new Promise(resolve => setImmediate(resolve));
    busy = false;
    return data;
  };
  await m.transaction(async () => {
    const count = await m.updateMany(ids.map(_id => ({_id, name: 'updated'})));
    t.assert.strictEqual(count, 2);
    deferred = resume.promise.then(() => m.where({name: 'updated'}).count());
  });
  resume.resolve();
  t.assert.strictEqual(await deferred, 2);
});

test('concurrent transactions on the same model use separate sessions', async t => {
  const m = new model(defaultTable, defaultOptions);
  const failure = new Error('rollback');
  const entered = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const rollback = t.assert.rejects(m.transaction(async () => {
    entered.resolve();
    await resume.promise;
    await m.add({name: 'aborted'});
    throw failure;
  }), error => error === failure);
  await Promise.race([entered.promise, rollback]);
  try {
    await m.transaction(async () => {
      await m.add({name: 'committed'});
    });
  } finally {
    resume.resolve();
    await rollback;
  }
  const rows = await m.select();
  t.assert.deepStrictEqual(rows.map(row => row.name), ['committed']);
});

test('cache eviction lets the transaction commit before closing its client', async t => {
  const m = new model(defaultTable, defaultOptions);
  const socket = m.db().socket;
  await m.transaction(async session => {
    await m.add({name: 'first'});
    // Ten other configurations evict the original think-instance entry.
    for (let i = 1; i <= 10; i++) {
      const tenant = new model(defaultTable, {...defaultOptions, prefix: 'tenant' + i});
      t.assert.notStrictEqual(tenant.db().socket, socket);
    }
    await new Promise(resolve => setImmediate(resolve));
    t.assert.strictEqual(session.hasEnded, false);
    const related = m.mongo('think');
    await related.add({name: 'related'}, {session});
    await m.add({name: 'second'});
  });
  await socket.close();
  t.assert.notStrictEqual(m.db().socket, socket);
  t.assert.strictEqual(m.db().socket, new model(defaultTable, defaultOptions).db().socket);
  t.assert.strictEqual(await m.count(), 2);
  t.assert.strictEqual(await m.mongo('think').count(), 1);
});

test('transaction failed with multi connection', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.transaction(async session => {
    n.options.session = session;
    await m.add({name: 'thinkjs'});
    await n.add({name: 'thinkjs2'});
    throw Error('transaction failed');
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 0);
});

test('transaction with multi connection', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.transaction(async session => {
    n.options.session = session;
    await m.add({name: 'thinkjs'});
    await n.add({name: 'thinkjs2'});
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 2);
});

test('transaction with update', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.add({name: 'thinkjs'});
  await m.transaction(async session => {
    n.options.session = session;
    await n.where({name: 'thinkjs'}).update({name: 'thinkjs2'});
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret[0].name, 'thinkjs2');
});

test('transaction failed with update', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.add({name: 'thinkjs'});
  await m.transaction(async session => {
    n.options.session = session;
    await n.where({name: 'thinkjs'}).update({name: 'thinkjs2'});
    throw Error('transaction failed');
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret[0].name, 'thinkjs');
});

test('transaction with delete', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.add({name: 'thinkjs'});
  await m.transaction(async session => {
    n.options.session = session;
    await n.where({name: 'thinkjs'}).delete();
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 0);
});

test('transaction failed with delete', async t => {
  const m = new model(defaultTable, defaultOptions);
  const n = new model(defaultTable, defaultOptions);
  await m.add({name: 'thinkjs'});
  await m.transaction(async session => {
    n.options.session = session;
    await n.where({name: 'thinkjs'}).delete();
    throw Error('transaction failed');
  }).catch(e => {});
  const ret = await m.select();
  t.assert.strictEqual(ret.length, 1);
});
