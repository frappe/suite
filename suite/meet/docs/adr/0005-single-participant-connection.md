# Use one active Participant Connection per participant

An authenticated participant has at most one active Participant Connection in a Meet Room. Suite holds the connection ID each participant's call runs on. A different device must confirm takeover before Suite moves the call to it.

## Consequences

- A reconnect with the same connection ID keeps its place in the call.
- A different connection first receives a conflict and cannot disrupt the incumbent.
- Confirmed takeover changes ownership under the Meet Room lock and disconnects the old connection. A
  stale confirmation cannot evict a newer owner.
