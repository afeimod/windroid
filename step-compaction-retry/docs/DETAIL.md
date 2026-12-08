# Scheduled context compaction

This bundle adds a Host plugin that counts `agent/pre-step` events independently for each live agent. Every 80th event it calls the already-mounted `ctx.compaction.compactIfNeeded(agent, 'context-overflow', signal)` service. This selects the backend's forced overflow-recovery policy rather than waiting for its normal token-pressure threshold.

## Retry behavior

A thrown compaction error is retried up to two additional times by default, with a 500 ms delay between attempts. These values and the interval are set in `cordis.patch.yml` (`stepInterval`, `maxRetries`, `retryDelayMs`). The active turn's abort signal is passed to each attempt and to the wait; cancellation stops further retries. A `null` result means the backend found no safe range to compact, so it is treated as a completed no-op, not a failure to retry.

## Requirements and limits

The profile must already provide `@deepseek-ai/dsh-compaction-basic` as `ctx.compaction`, plus the normal LLM, session, and token-meter services required by that backend. This bundle does not install a second compaction engine. As with the backend, a summary cannot shrink system instructions, tool definitions, an oversized request envelope, or a single indivisible history unit. The plugin is per-agent: separate agents each start their own 80-event counter. It does not alter the DSH project root or session history except when the existing compaction backend commits a summary/pruning result.
