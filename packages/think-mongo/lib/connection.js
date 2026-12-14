const {ConnectionString} = require('mongodb-connection-string-url');

// The current driver always uses unified topology and TCP keepalive.
const obsolete = new Set([
  'usenewurlparser', 'useunifiedtopology', 'autoreconnect', 'reconnecttries',
  'reconnectinterval', 'keepalive', 'keepaliveinitialdelay'
]);
const booleans = new Set([
  'ssl', 'sslvalidate', 'tls', 'tlsinsecure', 'tlsallowinvalidcertificates',
  'tlsallowinvalidhostnames', 'retrywrites', 'retryreads', 'directconnection',
  'loadbalanced', 'journal', 'j', 'ignoreundefined', 'promotevalues', 'promotelongs',
  'promotebuffers', 'monitorcommands'
]);

// The old adapter interpolated already-escaped values into the connection string.
function decodeLegacy(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function legacyUri(config) {
  const {host = '127.0.0.1', port = 27017, user, password = '', database = ''} = config;
  const hosts = Array.isArray(host) ? host : [host];
  const ports = Array.isArray(port) ? port : [port];
  if (!hosts.length) throw new TypeError('At least one MongoDB host is required');
  const seeds = hosts.map((name, index) => {
    const number = Number(ports[index] ?? ports[0] ?? 27017);
    if (!Number.isInteger(number) || number < 1 || number > 65535) {
      throw new TypeError('Invalid MongoDB port');
    }
    if (name.includes(':') && !name.startsWith('[')) name = '[' + name + ']';
    return name + ':' + number;
  });
  const encode = value => encodeURIComponent(decodeLegacy(value));
  const auth = user ? encode(user) + ':' + encode(password) + '@' : '';
  const uri = new ConnectionString('mongodb://' + auth + seeds.join(',') + '/' + encode(database));
  const params = uri.searchParams;
  for (const [key, value] of Object.entries(config.options || {})) {
    const name = key.toLowerCase();
    if (obsolete.has(name) || value == null) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, booleans.has(name) ? String(item).toLowerCase() : String(item));
    }
  }

  if (params.has('sslValidate')) {
    const validate = params.get('sslValidate');
    if (validate !== 'true' && validate !== 'false') {
      throw new TypeError('sslValidate must be true or false');
    }
    if (!params.has('tlsAllowInvalidCertificates') && !params.has('tlsInsecure')) {
      params.set('tlsAllowInvalidCertificates', String(validate === 'false'));
    }
    params.delete('sslValidate');
  }
  // Driver 3.x used direct connections for a single seed without a replica set.
  if (hosts.length === 1 && !params.has('replicaSet') &&
      !params.has('directConnection') && !params.has('loadBalanced')) {
    params.set('directConnection', 'true');
  }
  const limit = config.connectionLimit ?? params.get('poolSize');
  if (limit != null) params.set('maxPoolSize', String(limit));
  params.delete('poolSize');
  return uri;
}

module.exports = function connectionSettings(config) {
  // Reject input that URL normalization would silently turn into a different path.
  if (config.uri && (/[\p{Cc} ]/u.test(config.uri) ||
      /^mongodb(?:\+srv)?:\/\/[^/?#]*\/[^?#]*\//u.test(config.uri))) {
    throw new TypeError('Invalid database name or unescaped whitespace in the MongoDB URI');
  }
  const uri = config.uri ? new ConnectionString(config.uri) : legacyUri(config);
  const database = (config.uri && config.database) || decodeURIComponent(uri.pathname.slice(1));
  if (!database.trim() || /[\p{Cc} ./\\]/u.test(database)) {
    throw new TypeError('A valid MongoDB database name is required in the URI or database option');
  }

  const params = uri.searchParams;
  const options = {};
  // Explicit URI options must win over the adapter's defaults.
  if (!params.has('maxPoolSize') && !params.has('minPoolSize')) options.maxPoolSize = 5;
  if (!params.has('serverSelectionTimeoutMS')) options.serverSelectionTimeoutMS = 5000;
  if (!params.has('connectTimeoutMS')) options.connectTimeoutMS = 5000;
  if (!params.has('waitQueueTimeoutMS')) options.waitQueueTimeoutMS = config.acquireTimeoutMillis ?? 3000;
  return {uri: config.uri || uri.toString(), database, options};
};
