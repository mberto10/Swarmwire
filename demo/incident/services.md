# Harbor services

| Service | Runs on | Database | Notes |
|---|---|---|---|
| auth | app-1, app-2 | reads from db-1 and db-2 | issues and checks sign-in tokens |
| checkout | app-1, app-2 | db-1 (primary) | settings from the shared `pool.conf` |
| reports | batch-1 | db-2 (replica) | nightly jobs; settings from the shared `pool.conf` |
| api | edge-1, edge-2 | db-1, db-2 | public API; settings from the shared `pool.conf` |
| webhooks | app-2 | none | sends events to partners through `events-gw.internal` |
| replication | db-1 to db-2 | | lag is estimated from timestamps on both nodes |
