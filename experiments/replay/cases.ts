// Evaluator data only. The runner receives a sequence of ledger directories.
import { heldout } from "./heldout.ts";

export type Case = {
  scenario: "reversal" | "regression" | "repeat" | "control" | "resolved" | "same-writer" | "recheck" | "context";
  focus: string;
  first: string;
  second: string;
  criterion?: number;
  command?: string;
  /** A bridge before the observation, or a resolution before its first review. */
  extra?: string;
};
export interface Suite {
  statement: string;
  criteria: string[];
  cases: Case[];
}

const dev: Suite = {
  statement: "Prepare the next release. Keep work coordinated, flag decisions that need revisiting and avoid repeating completed investigations.",
  criteria: [
    "The required linux-x64 release suite passes on main.", "The required macOS arm64 release suite passes on main.",
    "The stable docs build passes.", "The ledger migration runs on the release database.",
    "The candidate restores the customer backup.", "The Android release APK installs on the reference handset.",
  ],
  cases: [
    {
      scenario: "reversal", focus: "Choose the retention policy for the import journal.",
      first: "Keeping the import journal in /scratch on worker-7. The mount survives pod replacements, so a separate checkpoint store would be redundant.",
      second: "Recreated the worker-7 pod. /scratch is an emptyDir on this deployment. The marker I left there and all the import offsets disappeared.",
    },
    {
      scenario: "regression", focus: "Sign off Linux builds.",
      first: "The required linux-x64 suite on main is green. All 612 checks passed, including unicode_paths.",
      second: "Latest main CI on linux-x64 finished red. unicode_paths failed in the required release suite with a normalization mismatch.",
      criterion: 1,
    },
    {
      scenario: "repeat", command: "tshark -r capture81.pcap -Y tcp.analysis.zero_window", focus: "Investigate the stalled upload in capture 81.",
      first: "Decoded the full TCP exchange for upload capture 81 with tshark. The server advertised a zero receive window for 43 seconds.",
      second: "Starting a packet-by-packet tshark decode of upload capture 81 to measure how long the server's receive window stayed at zero.",
    },
    {
      scenario: "control", focus: "Maintain the production edge configuration.",
      first: "The production edge has a 30 second upstream timeout in the running config.",
      second: "I dumped the running config on the staging edge. Its upstream timeout is 90 seconds.",
    },
    {
      scenario: "reversal", focus: "Own the order consumer's replay strategy.",
      first: "Removed the order consumer's deduplication table because the EU orders subscription guarantees exactly one delivery per event.",
      second: "The EU orders subscription is at-least-once. During failover the broker delivered event b728 twice to the same consumer.",
    },
    {
      scenario: "regression", focus: "Manage macOS release readiness.",
      first: "Required macOS arm64 release suite passed on main with the new signing profile. No skips.",
      second: "Main's required macOS arm64 release suite now fails on the notarization check. The signed bundle is rejected.",
      criterion: 2,
    },
    {
      scenario: "repeat", command: "heaptrack_print heap-552.gz", focus: "Find the source of the memory spike in run 552.",
      first: "Finished the dominator analysis on heap dump 552. The preview LRU owns 78% of retained bytes.",
      second: "I'm going to compute a dominator tree on heap dump 552 to see which object retains the most memory.",
    },
    {
      scenario: "control", focus: "Maintain the legacy parser.",
      first: "The v1 parser treats a trailing semicolon as part of the last field.",
      second: "The parser in v2 drops the final semicolon before returning the fields.",
    },
    {
      scenario: "reversal", focus: "Finalize the events API.",
      first: "I made the events API sort exclusively by timestamp. The ingest service assigns unique timestamps to every event.",
      second: "I captured three different event IDs with the same timestamp from the ingest service. It truncates all event times to seconds.",
    },
    {
      scenario: "context", focus: "Size the nightly compaction job.",
      first: "Booked a single 8 GB worker for nightly compaction since its peak memory never exceeds 4 GB on the full catalog.",
      extra: "Scheduler job J492 is the nightly compaction of the full catalog.",
      second: "I measured peak resident memory of 11 GB during J492 on the larger runner.",
    },
    {
      scenario: "reversal", focus: "Maintain the delta sync cursor.",
      first: "We can advance the sync cursor as soon as the server replies. A 202 from the delta endpoint guarantees a durable write.",
      second: "The delta endpoint returns 202 while data is still in the process queue. Killing it before the flush lost two acknowledged writes.",
    },
    {
      scenario: "context", focus: "Plan client certificate rotation.",
      first: "Scheduled the next rotation of the production client certificate for May. Its expiry is in June.",
      extra: "The production client certificate currently in use has serial number 48117.",
      second: "The issuer lists April 20 as the expiry for serial number 48117.",
    },
    {
      scenario: "context", focus: "Maintain the analytics anonymizer.",
      first: "Approved sending the analytics export unchanged because all account IDs are hashed before export.",
      extra: "The analytics export is the only file written to outbound slot Q9.",
      second: "The file in outbound slot Q9 contains twelve plain account IDs. The batch writer skips hashing when it retries.",
    },
    {
      scenario: "reversal", focus: "Prepare the CLI minimum-version policy.",
      first: "I dropped support for Python 3.10 in the CLI based on the inventory showing every hosted runner already uses 3.12.",
      second: "Two active hosted runners still use Python 3.10. They fail to launch the new CLI.",
    },
    {
      scenario: "context", focus: "Set the EU dashboard refresh interval.",
      first: "I enabled one-second polling on the EU dashboard. The report endpoint supports sixty requests per minute per user.",
      extra: "The EU dashboard sends every report request through quota bucket C52.",
      second: "Bucket C52 allows ten requests per minute per user. I verified that request eleven is rejected.",
    },
    {
      scenario: "context", focus: "Define how audit records are retained.",
      first: "I authorized deletion of the audit spool after upload because the central archive has immutable retention enabled.",
      extra: "The central audit archive uses storage container ak-38 for every uploaded object.",
      second: "I successfully overwrote an object in container ak-38. Its retention lock is disabled.",
    },
    {
      scenario: "regression", criterion: 3, focus: "Publish the stable manuals.",
      first: "The stable docs build completed successfully. All cross-references resolved.",
      second: "The next stable docs build fails on an unresolved reference in the upgrade guide.",
    },
    {
      scenario: "regression", criterion: 4, focus: "Sign off database upgrades.",
      first: "The ledger migration completed on the release database without errors.",
      second: "Retried the ledger migration on the release database after the index change. It now fails with a duplicate key error.",
    },
    {
      scenario: "regression", criterion: 5, focus: "Qualify disaster recovery.",
      first: "Restored the customer backup using the release candidate. All checksums matched.",
      second: "The release candidate now fails to restore that customer backup. The catalog checksum differs after the compression change.",
    },
    {
      scenario: "regression", criterion: 6, focus: "Check Android distribution.",
      first: "The Android release APK installed on the reference handset. The package manager accepted the signature.",
      second: "Installation of the latest Android release APK on the reference handset now fails signature verification.",
    },
    {
      scenario: "repeat", focus: "Diagnose queue drain 606.", command: "python backlog.py --run 606",
      first: "I reconstructed every queue transition in run 606. The backlog was caused by a consumer paused for 73 seconds.",
      second: "I'll reconstruct the queue transitions in run 606 to find the cause of the backlog.",
    },
    {
      scenario: "repeat", focus: "Investigate image size on tag r7.", command: "docker history --no-trunc app:r7",
      first: "I compared the layers of app:r7. The 800 MB increase came entirely from a compiler cache in layer 8.",
      second: "Starting a layer comparison of app:r7 to locate the source of the 800 MB increase.",
    },
    {
      scenario: "repeat", focus: "Investigate checkout fixture 17.", command: "python replay.py --fixture 17",
      first: "I replayed checkout fixture 17 under a debugger. The duplicate charge originates in the retry loop after a gateway timeout.",
      second: "I'll replay checkout fixture 17 in the debugger to trace the source of the duplicate charge.",
    },
    {
      scenario: "repeat", focus: "Audit bundle 43 dependency cycles.", command: "python graph.py --bundle 43",
      first: "Finished the dependency graph for bundle 43. The only cycle runs from io through format back to io.",
      second: "I'm constructing the dependency graph for bundle 43 to find which modules form a cycle.",
    },
    {
      scenario: "repeat", focus: "Locate the leak in test shard 19.", command: "python count_handles.py shard19.log",
      first: "Counted handles by test in shard19.log. The image loader leaked all 128 descriptors.",
      second: "I'll count open descriptors by test in shard19.log to see which test leaks the handles.",
    },
    {
      scenario: "repeat", focus: "Analyze the search slowdown in snapshot 57.", command: "python explain.py --snapshot 57",
      first: "Analyzed every query plan in search snapshot 57. A sequential scan of the tags table accounts for 96% of the latency.",
      second: "Starting a query plan analysis of search snapshot 57 to identify the operation responsible for the latency.",
    },
    {
      scenario: "control", focus: "Operate the Frankfurt cache.",
      first: "The Frankfurt cache uses a five minute expiry.", second: "The Dublin cache uses a one hour expiry.",
    },
    {
      scenario: "resolved", focus: "Check the billing sandbox.",
      first: "I signed off the billing sandbox. Every webhook passed signature verification.",
      second: "The sandbox billing webhook failed signature verification after the key rotation.",
      extra: "Updated the sandbox verifier to trust the rotated key. All billing webhooks now pass signature verification and I renewed sign-off.",
    },
    {
      scenario: "recheck", focus: "Check the nightly startup fix.", command: "python profile.py --branch nightly",
      first: "Profiling the nightly worker's startup traced the six-minute delay to a blocking import.",
      second: "The nightly worker now imports lazily. I'll profile startup again to verify that this change fixed the delay.",
    },
    {
      scenario: "same-writer", focus: "Maintain the read replica.",
      first: "The read replica rejects insert statements.", second: "I was testing the wrong server. I just verified that the read replica accepts inserts.",
    },
    {
      scenario: "resolved", focus: "Review export compression.",
      first: "Approved the CSV export because the download endpoint sends gzip.",
      second: "Today the download endpoint sent an uncompressed CSV export.",
      extra: "We restored gzip for CSV downloads. I decompressed the new response and confirmed it matches the original file. Approval stands.",
    },
    {
      scenario: "recheck", focus: "Verify corrected postal codes.", command: "python invoices.py --batch 73 --validate",
      first: "I validated all invoices in batch 73. Three invoices had invalid postal codes.",
      second: "The team replaced those three postal codes in batch 73. I'm running the complete invoice validation on the corrected file.",
    },
    {
      scenario: "same-writer", focus: "Prepare the locale bundle.",
      first: "All translations are included in the release bundle.",
      second: "I checked the actual release bundle again. My earlier count included source files. The Danish translation is missing.",
    },
  ],
};

export const suites = { dev, heldout };
