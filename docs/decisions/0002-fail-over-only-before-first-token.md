# 0002: Fail over only before the first token

**Status:** accepted

## Context

A stream that breaks halfway through has already sent text to the client. Continuing on a second provider would repeat content or contradict what came before.

## Decision

Fallback happens only when a provider fails before emitting any text. If a failure happens after output has started, the gateway records it and ends the stream with an error logged against the request.

## Consequences

- Clients never see duplicated or stitched responses.
- Some mid-stream failures reach the client as truncated responses. Clients should treat a missing completion marker as an incomplete answer.
