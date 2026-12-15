const {AsyncLocalStorage} = require('node:async_hooks');

// Query options are consumed by each call. Keep transaction state separate
// from them and local to the callback, including across awaits.
const transactions = new AsyncLocalStorage();

exports.getSession = model => transactions.getStore()?.get(model)?.session;

exports.getSocket = config => {
  const active = transactions.getStore();
  if (!active) return;
  // A related model may be created after think-instance evicted this socket.
  // Match configurations in the same way as the instance cache.
  for (const {socket} of active.values()) {
    if (socket.config === config || JSON.stringify(socket.config) === JSON.stringify(config)) {
      return socket;
    }
  }
};

exports.run = (model, fn, options) => {
  const socket = model.db().socket;
  const supplied = model.options.session;
  delete model.options.session;
  return socket.withClient(async client => {
    const session = supplied || client.startSession();
    const active = new Map(transactions.getStore());
    try {
      session.startTransaction(options);
      active.set(model, {session, socket});
      await transactions.run(active, fn, session, client);
      await session.commitTransaction();
    } catch (err) {
      if (session.inTransaction()) await session.abortTransaction();
      throw err;
    } finally {
      // Timers and deferred callbacks can outlive the transaction.
      active.clear();
      await session.endSession();
    }
  });
};
