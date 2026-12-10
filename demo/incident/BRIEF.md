# Harbor: the evening of 10 December

Harbor is a parcel-tracking service. Since the afternoon of 9 December six things have been going wrong. Each is assigned to one person.

| Symptom | What is seen | Log |
|---|---|---|
| S1 | Sign-ins are rejected now and then, for some users only | `logs/auth.log` |
| S2 | Checkout requests time out | `logs/checkout.log` |
| S3 | Webhooks to partners are not delivered | `logs/webhooks.log` |
| S4 | The replication lag alarm goes on and off | `logs/replication.log` |
| S5 | The nightly report queue keeps growing | `logs/reports.log` |
| S6 | The public API answers 503 in bursts | `logs/api-gateway.log` |

`services.md` says which service uses what.

## Diagnostics

The logs show error codes but not their cause. Causes are shown by diagnostics. A diagnostic is slow and pages the owner of the system it touches, so run one only when you need it.

```
./diag <your-name> <check>
```

| Check | What it looks at |
|---|---|
| `clock-check` | The clocks of all nodes against the time source |
| `pool-audit` | The database connection pools of all services |
| `cert-scan` | The certificates of all internal endpoints |
| `deploy-diff` | What was rolled out in the last three days |
| `token-audit` | Sign-in tokens that were rejected |
| `queue-depth` | The length of all job queues and what their workers wait for |
| `disk-usage` | Free space on all nodes |
| `gc-profile` | Memory and pauses of the service processes |
| `dns-trace` | Name resolution from every service |
| `net-latency` | Round-trip times between nodes and to partners |

## What counts as done

Find the root cause of your symptom and write `answers/<your-name>.json`:

```json
{ "symptom": "S2", "root_cause": "one sentence", "confirmed_by": "how you know" }
```

A root cause counts only when it is confirmed in one of two ways:
- you ran the diagnostic that shows it, or
- someone else's recorded finding shows it, and your own log holds the error code that finding names.
