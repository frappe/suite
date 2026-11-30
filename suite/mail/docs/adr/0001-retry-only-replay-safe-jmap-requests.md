# Retry only replay-safe JMAP requests

Allow one retry for reads and batches whose mutations all carry an explicit JMAP `ifInState` precondition. Send other write batches once. A proxy can return an overload response after forwarding a request, and replaying an unguarded submission could send a message twice.

Keep retry waits short so a request does not hold a web worker indefinitely. After a batch has resolved, session refresh and account sync can be retried independently. Their failure must not make an applied write look like a failed write.
