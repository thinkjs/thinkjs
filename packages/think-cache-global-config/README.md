# think-cache-global-config

An encrypted Vercel Global Config adapter for ThinkJS cache. Set the adapter
handle to `require('think-cache-global-config')` and configure these fields:

- `connection`: Global Config read connection string.
- `token`: Vercel API token authorized to update the store.
- `teamId`: Optional team ID for the write API.
- `secret`: A random encryption secret of at least 16 characters.
- `timeout`: Entry lifetime in milliseconds, supplied by ThinkJS cache.

Expired entries are treated as misses. Global Config updates may take time to
propagate to other instances. Use separate stores for separate deployments if
their cache keys can overlap.
