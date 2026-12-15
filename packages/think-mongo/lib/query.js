const helper = require('think-helper');
const Socket = require('./socket.js');
const transaction = require('./transaction.js');
const Parser = require('./parser.js');

const SOCKET = Symbol('think-mongo-socket');
const PARSER = Symbol('think-mongo-parser');

module.exports = class Query {
  constructor(config) {
    this.config = config;
    this.lastInsertId = '';
  }
  /**
   * get socket instance
   */
  get socket() {
    const pinned = transaction.getSocket(this.config);
    if (pinned) return pinned;
    // Rejoin the shared cache when a previously evicted client has closed.
    if (this[SOCKET]?.pending) return this[SOCKET];
    this[SOCKET] = Socket.getInstance(this.config);
    return this[SOCKET];
  }
  /**
   * get parser instance
   */
  get parser() {
    if (this[PARSER]) return this[PARSER];
    this[PARSER] = new Parser();
    return this[PARSER];
  }
  /**
   * add data
   * @param {Object} data
   * @param {Object} options
   */
  add(data, options) {
    return this.socket.autoRelease(async connection => {
      const collection = connection.collection(options.table);
      const {insertedId} = await collection.insertOne(data, options);
      this.lastInsertId = insertedId.toString();
      return this.lastInsertId;
    });
  }
  /**
   * add data list
   * @param {Array} dataList
   * @param {Object} options
   */
  addMany(dataList, options) {
    return this.socket.autoRelease(async connection => {
      const collection = connection.collection(options.table);
      const {insertedIds} = await collection.insertMany(dataList, options);
      this.lastInsertId = dataList.map((item, index) => insertedIds[index].toString());
      return this.lastInsertId;
    });
  }
  /**
   * set collection limit
   * @param  {Object} collection []
   * @param  {String} limit      []
   * @return {Object}            []
   */
  limit(collection, limit) {
    limit = this.parser.parseLimit(limit);
    if (limit[0]) {
      collection.skip(limit[0]);
    }
    if (limit[1]) {
      collection.limit(limit[1]);
    }
    return collection;
  }
  /**
   * parse group
   * @param  {String} group []
   * @return {Object}       []
   */
  group(group) {
    group = this.parser.parseGroup(group);
    const length = group.length;
    if (length === 0) {
      return {_id: null};
    } else if (length === 1) {
      return {_id: `$${group[0]}`};
    } else {
      const result = {};
      group.forEach(item => {
        result[item] = `$${item}`;
      });
      // return result
      return {_id: result};
    }
  }
  /**
   * select data
   * @param {Object} options
   */
  select(options) {
    const where = this.parser.parseWhere(options.where);
    const distinct = this.parser.parseDistinct(options.distinct);
    const field = this.parser.parseField(options.field);
    const order = this.parser.parseOrder(options.order);

    return this.socket.autoRelease(connection => {
      let collection = connection.collection(options.table);
      if (distinct) {
        return collection.distinct(distinct, where, {session: options.session});
      }
      collection = collection.find(where, {session: options.session}).project(field);
      collection = this.limit(collection, options.limit);
      collection = collection.sort(order);
      return collection.toArray();
    });
  }
  /**
   * update data
   * @param {Object} data
   * @param {Object} options
   */
  update(data, options) {
    const where = this.parser.parseWhere(options.where);
    const limit = this.parser.parseLimit(options.limit);

    return this.socket.autoRelease(connection => {
      const collection = connection.collection(options.table);
      // add $set for data
      let flag = true;
      for (const key in data) {
        if (key[0] !== '$') {
          flag = false;
          break;
        }
      }
      if (!flag) {
        data = {$set: data};
      }
      return limit[1] === 1
        ? collection.updateOne(where, data, options)
        : collection.updateMany(where, data, options);
    });
  }
  /**
   * delete data
   * @param {Object} options
   */
  delete(options) {
    const where = this.parser.parseWhere(options.where);
    const limit = this.parser.parseLimit(options.limit);

    return this.socket.autoRelease(connection => {
      const collection = connection.collection(options.table);
      const removeOpt = {session: options.session};
      return limit[1] === 1
        ? collection.deleteOne(where, removeOpt)
        : collection.deleteMany(where, removeOpt);
    });
  }
  /**
   * get data count
   * @param {Object} options
   */
  async count(options) {
    const where = this.parser.parseWhere(options.where);
    const aggregate = [];
    if (!helper.isEmpty(where)) {
      aggregate.push({$match: where});
    }

    const group = this.group(options.group);
    group.total = {$sum: 1};
    aggregate.push({$group: group});

    const order = this.parser.parseOrder(options.order);
    if (!helper.isEmpty(order)) {
      aggregate.push({$sort: order});
    }

    const data = await this.aggregate(options.table, aggregate, {session: options.session});
    return options.raw ? data : ((data[0] && data[0].total) || 0);
  }
  /**
   * get data sum
   * @param {Object} options
   */
  async sum(options) {
    const where = this.parser.parseWhere(options.where);
    const group = this.group(options.group);
    group.total = {$sum: `$${options.field}`};
    const order = this.parser.parseOrder(options.order);
    const aggregate = [];
    if (!helper.isEmpty(where)) {
      aggregate.push({$match: where});
    }
    aggregate.push({$group: group});
    if (!helper.isEmpty(order)) {
      aggregate.push({$sort: order});
    }
    const data = await this.aggregate(options.table, aggregate, {session: options.session});
    if (group._id) {
      return data.map(item => ({group: item._id, total: item.total}));
    }
    return options.raw ? data : ((data[0] && data[0].total) || 0);
  }
  /**
   * create collection indexes
   * @param  {String} table   []
   * @param  {Object} indexes []
   * @return {Promise}         []
   */
  ensureIndex(table, indexes, options = {}) {
    if (options === true) {
      options = {unique: true};
    }
    if (helper.isString(indexes)) {
      indexes = indexes.split(/\s*,\s*/);
    }
    if (helper.isArray(indexes)) {
      const result = {};
      indexes.forEach(item => {
        result[item] = 1;
      });
      indexes = result;
    }
    return this.socket.autoRelease(connection => {
      const collection = connection.collection(table);
      return collection.createIndex(indexes, options);
    });
  }
  /**
   * aggregate
   * @param  {String} table   []
   * @param  {Object} options []
   * @return {Promise}         []
   */
  aggregate(table, pipeline, options) {
    return this.socket.autoRelease(connection => {
      const collection = connection.collection(table);
      const stages = Array.isArray(pipeline) ? pipeline : [pipeline];
      return collection.aggregate(stages, options).toArray();
    });
  }
};
