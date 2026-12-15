# think-mongo

MongoDB adapter for ThinkJS. Version 3 requires Node.js 20.19+ and MongoDB 4.4+.

## Connection settings

Register `require('think-mongo')(think.app)` in your extensions and configure the MongoDB adapter in `config/adapter.js`.

```js
exports.model = {
  type: 'mongo',
  mongo: {
    uri: process.env.MONGO_URI,
    database: 'blog'
  }
};
```

The adapter accepts `mongodb://` and `mongodb+srv://` URIs. The URI supplies the connection options and credentials. Set `database` to select a different application database or to supply a missing database name. Set `authSource` in the URI to specify the authentication database.

Existing configurations can keep using separate fields.

```js
exports.model = {
  type: 'mongo',
  mongo: {
    host: ['db1.example.org', 'db2.example.org', 'db3.example.org'],
    port: 27017,
    database: 'blog',
    user: process.env.MONGO_USER,
    password: process.env.MONGO_PASSWORD,
    options: {
      replicaSet: 'rs0',
      authSource: 'admin',
      tls: true
    }
  }
};
```

A scalar port applies to all hosts. A port array supplies one port per host and falls back to its first entry. A single host without a replica set retains the old direct connection default. Set `options.directConnection` to override it.

## Upgrading from 2.x

- The driver manages the connection pool. For separate fields, `connectionLimit` takes precedence over `options.poolSize` and then `options.maxPoolSize`. The default maximum is five unless you specify a pool size.
- Server selection and connection timeouts default to 5000 ms each. Set `serverSelectionTimeoutMS` and `connectTimeoutMS` in the URI or options to override them. A failed initial connection rejects all waiting requests. A later request can retry.
- Legacy fields accept percent-encoded usernames, passwords and database names. To represent a literal percent sign in an escape sequence, encode it as `%25`.
- The model API retains `ObjectID` and returns affected row counts. Direct users of `getConnection()` receive a shared MongoClient. Use `close()` when shutting down.

## Long-running applications

Models with the same configuration share one MongoClient per process. The driver maintains a separate pool for each server in the topology. Size `maxPoolSize` for each server and account for the number of worker processes. Monitoring connections are additional. The old `connectionLimit` capped the number of clients in the outer pool, so the same value can have a different effect on concurrency.

`acquireTimeoutMillis` now sets `waitQueueTimeoutMS` unless the latter is explicitly configured. It limits the wait for an available socket in the driver's pool. Server selection and initial connection have separate timeouts.

The instance cache holds up to ten configurations. On eviction or shutdown, the adapter waits for active model operations and transactions before closing the client. Stop accepting new work before calling `close()`. Callers using a raw client are responsible for finishing that work first.

Sequential reads and writes on the model that starts a transaction use the same session until the callback completes. Pass the session explicitly to operations on other models. Use separate model instances for independent query builders.

## Tests

Run `pnpm --filter think-mongo test` against a local MongoDB replica set. The default database is `think_db` on port 27017. Set `THINK_MONGO_TEST_URI` to use a different test database. Run `node --test test/socket.js test/parse.js` inside this package for the offline checks.
