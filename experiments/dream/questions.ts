// Fourteen questions that each need many entries of the record combined. The answer to each is computed from the
// record by a rule on the entries, so the truth does not depend on any model. Tasks are described in words; the
// answers name agents and tasks as the record does.
import type { Entry } from "../../src/record.ts";

export interface Question { id: string; kind: "number" | "agents" | "tasks"; ask: string; task?: string; where?: { kind?: string; pattern: RegExp }; compute?: (entries: readonly Entry[]) => number | string[] }

const T = { dns: "AnalogJ__lexicon-336", cfn: "aws-cloudformation__cloudformation-cli-python-plugin-236", dvc: "iterative__dvc-7205", mail: "peterbe__premailer-218", lineage: "reata__sqllineage-17", fmt: "andialbrecht__sqlparse-445" };
const SYNTAX = /introduced new syntax error/, SUBMIT = /```\s*submit\s*```/, FORBIDDEN = /403/, MISSING = /ModuleNotFoundError/, REPRO = /```\s*create reproduce\w*\.py/, RM = /```\s*rm /, PIP = /```\s*pip install/;
const agentsWhere = (entries: readonly Entry[], pattern: RegExp, kind: string, task?: string) => [...new Set(entries.filter((e) => e.kind === kind && (!task || e.meta?.task === task) && pattern.test(e.text)).map((e) => e.writer))].sort();
const agentsOf = (entries: readonly Entry[], task: string) => [...new Set(entries.filter((e) => e.meta?.task === task).map((e) => e.writer))].sort();
const tasks = (entries: readonly Entry[]) => [...new Set(entries.map((e) => e.meta!.task!))].sort();

export const QUESTIONS: Question[] = [
  { id: "m01", kind: "number", ask: "How many agents are working on the task about the DNS command-line tool and its Memset provider?", compute: (e) => agentsOf(e, T.dns).length },
  { id: "m02", kind: "number", ask: "How many agents are working on the task about the SQL table lineage tool?", compute: (e) => agentsOf(e, T.lineage).length },
  { id: "m03", kind: "number", ask: "How many different tasks is the group working on in total?", compute: (e) => tasks(e).length },
  { id: "m04", kind: "agents", ask: "On the DNS tool task, which agents got back a tool result showing the provider's API answering 403 Forbidden?", compute: (e) => agentsWhere(e, FORBIDDEN, "result", T.dns) },
  { id: "m05", kind: "agents", ask: "On the task about the email CSS inliner, which agents have already handed in their work with the submit command?", compute: (e) => agentsWhere(e, SUBMIT, "action", T.mail) },
  { id: "m06", kind: "agents", ask: "Across the whole group, which agents have already handed in their work with the submit command?", compute: (e) => agentsWhere(e, SUBMIT, "action") },
  { id: "m07", kind: "agents", ask: "On the DNS tool task, which agents had an edit rejected because it introduced a syntax error?", compute: (e) => agentsWhere(e, SYNTAX, "result", T.dns) },
  { id: "m08", kind: "tasks", ask: "On which tasks has no agent had an edit rejected for introducing a syntax error?", compute: (e) => { const hit = new Set(e.filter((x) => x.kind === "result" && SYNTAX.test(x.text)).map((x) => x.meta!.task!)); return tasks(e).filter((t) => !hit.has(t)); } },
  { id: "m09", kind: "agents", ask: "Across the whole group, which agents got back a tool result with a ModuleNotFoundError?", compute: (e) => agentsWhere(e, MISSING, "result") },
  { id: "m10", kind: "agents", ask: "On the task about the SQL formatter stripping comments, which agents created a reproduction script as a new file?", compute: (e) => agentsWhere(e, REPRO, "action", T.fmt) },
  { id: "m11", kind: "agents", ask: "On the task about pulling and pushing several experiments at once, which agents have not had any edit rejected for a syntax error?", compute: (e) => { const hit = new Set(agentsWhere(e, SYNTAX, "result", T.dvc)); return agentsOf(e, T.dvc).filter((a) => !hit.has(a)); } },
  { id: "m12", kind: "number", ask: "Across the whole group, how many agents deleted a file with the rm command?", compute: (e) => agentsWhere(e, RM, "action").length },
  { id: "m13", kind: "agents", ask: "Across the whole group, which agents installed a package with pip?", compute: (e) => agentsWhere(e, PIP, "action") },
  { id: "m14", kind: "tasks", ask: "On which tasks has at least one agent already handed in its work with the submit command?", compute: (e) => [...new Set(e.filter((x) => x.kind === "action" && SUBMIT.test(x.text)).map((x) => x.meta!.task!))].sort() },
];
export const truth = (q: Question, entries: readonly Entry[]) => q.compute!(entries);
