const {test} = require('node:test');
const Parser = require('../lib/parser');
const {ObjectId} = require('mongodb');
const parser = new Parser();

test('parseField with array field', async t => {
  const ret = parser.parseField(['name', 'gender'], 1);
  t.assert.strictEqual(ret.name, 0);
});

test('parseField with object field', async t => {
  const ret = parser.parseField({name: 'think'});
  t.assert.strictEqual(ret.name, 'think');
});

test('parseOrder', async t => {
  const ret = parser.parseOrder(true);
  t.assert.strictEqual(ret.$natural, 1);
});

test('parseOrder with array', async t => {
  const ret = parser.parseOrder(['id', 'name']);
  t.assert.deepStrictEqual(ret, [1, 1]);
});

test('parseOrder with array #2', async t => {
  const ret = parser.parseOrder('id DESC,name');
  t.assert.deepStrictEqual(ret, {id: -1, name: 1});
});

test('parseWhere converts hex IDs and keeps BSON IDs in nested arrays', t => {
  const id = new ObjectId();
  const ret = parser.parseWhere([
    {_id: id.toHexString()},
    {_id: id},
    {_id: {$in: [id]}}
  ]);
  t.assert.deepStrictEqual(ret[0]._id, id);
  t.assert.strictEqual(ret[1]._id, id);
  t.assert.strictEqual(ret[2]._id.$in[0], id);
});

test('parseWhere with array 2', async t => {
  const where = [{_id: 'thinkjs'}];
  const ret = parser.parseWhere(where);
  t.assert.deepStrictEqual(ret, [{_id: 'thinkjs'}]);
});
