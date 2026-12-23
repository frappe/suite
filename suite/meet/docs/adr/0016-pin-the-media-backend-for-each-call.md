# Pin the media backend for each call

The ordinary Meet Room link loads the meeting page. The page reads the site's route decision and mounts the call. The SDK exposes connection state, nearby media, participants, and supported actions to the Meet UI through its snapshots and lifecycle, and owns track attachment and receiver demand. The page uses those capabilities to render controls. Suite continues to own capture preferences before joining, room policy and meeting presentation.

Every call runs on Flock ([ADR 0020](0020-run-every-call-on-flock.md)). A call keeps the encryption it started with and reports it to late arrivals ([ADR 0019](0019-encrypt-flock-calls-in-the-browser.md)). Join and renewal revalidate the route server-side. Browser failure to load the SDK, reach the pinned route, or obtain authority is a visible failure.

Suite serializes route transitions with the Meet Room lock and stores the call pin before issuing authority.

Suite derives grant identity and roles from its session or proof-bound guest lease and applies its existing admission and moderation rules. Waiting clients receive no media authority. Removal, ban, denial, and end are acknowledged only after the selected backend accepts the corresponding authority change. A device conflict is confirmed against the observed ownership generation, as in [ADR 0005](0005-single-participant-connection.md). Recovery keeps the original call and connection identity pinned and requests fresh authority from Suite.
