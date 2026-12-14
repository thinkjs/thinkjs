const {MongoClient} = require('mongodb');
const thinkInstance = require('think-instance');
const connectionSettings = require('./connection.js');

class MongoSocket {
  constructor(config) {
    this.config = config;
  }

  // One MongoClient owns the pool for this adapter configuration. Concurrent
  // callers share the initial handshake, including its original error.
  getConnection() {
    if (!this.pending) {
      this.pending = this.connect().catch(error => {
        this.pending = undefined;
        throw error;
      });
    }
    return this.pending;
  }

  async connect() {
    const {uri, database, options} = connectionSettings(this.config);
    const client = new MongoClient(uri, options);
    try {
      if (this.config.logConnect) {
        const logger = this.config.logger || console.log; // eslint-disable-line no-console
        logger('Connecting to MongoDB');
      }
      await client.connect();
      this.database = database;
      return client;
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }
  }

  // Kept for transactions and callers using the old checkout API. The driver
  // now checks individual connections in and out for each operation.
  release() {
    return Promise.resolve();
  }

  async autoRelease(fn) {
    const client = await this.getConnection();
    return fn(client.db(this.database));
  }

  async close(connection) {
    const pending = this.pending;
    if (!pending) return;
    const client = await pending.catch(() => undefined);
    if (!client || pending !== this.pending || (connection && connection !== client)) return;
    this.pending = undefined;
    await client.close();
  }
}

module.exports = thinkInstance(MongoSocket);
