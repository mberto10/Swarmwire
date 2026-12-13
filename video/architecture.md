# Swarmwire architecture walkthrough

[Watch the film](swarmwire-architecture-v2.mp4?raw=true) · [English subtitles](swarmwire-architecture-v2.srt) · [Run the example](../README.md#run-it-without-an-api-key)

*This transcript follows the narration. The incident and the 50-agent team are illustrative. The [cache measurement](../docs/findings.md#2-the-cache-follows-message-boundaries) comes from a separate test.*

## 00:00 · The four parts

Swarmwire is a memory and coordination layer for long-running agent swarms, built on the SubQ stack.

It has four parts. A shared logbook, a router, an inbox for each agent, and a central goal state.

## 00:14 · One goal for 50 agents

Imagine fifty agents working on one codebase. How do they know what’s already been tried? The orchestrator sets the goal. Restore parcel tracking.

Three checks define success. Swarmwire writes the goal as entry one.

Agents state their focus and log their work. Writing needs no model call.

## 00:32 · The logbook as a prompt

SubQ Savant is an ultra-long-context language model. The logbook is its prompt. Savant reads the whole open log in one request, without a vector database or a separate retrieval step.

Agents use MCP tools to recall findings, ask questions and review the log.

## 00:51 · Routing a new finding

Agent Four leaves a question open about a replication alarm. Agent One finds the database clock is almost forty seconds fast.

For fast routing, Swarmwire uses SubQ Snap. Here, one call checks forty-nine agents’ tasks, one question and three goal criteria.

Snap double-checks the match. Agent Four gets the original report in its inbox.

Agent Four skips the diagnostic and fixes the clock. Agent Two reports raising the connection limit on every server.

## 01:22 · A progress check

The orchestrator asks Savant, what’s left to do? Putting the question last lets Savant reuse earlier sections from cache.

In one test, only a hundred and twelve of two point seven million input tokens missed the cache. Savant cites both fixes. The orchestrator signs them off.

## 01:40 · A review at handoff

Agent Two’s session ends. The log, goal and inboxes stay on disk. Agent Three finds one server still using the old settings.

At handoff, the orchestrator requests a review. No one has to guess what to search for. Savant links the two reports. Code checks the references, and Snap verifies the conflict.

Both originals go to Agent Two, who filed the first report.

## 02:04 · A new session

In a new session, Agent Two reads the goal and its inbox, then fixes the server. An hour later, the orchestrator confirms the error rate and signs off.

The swarm keeps the history. Each agent reads what it needs.
