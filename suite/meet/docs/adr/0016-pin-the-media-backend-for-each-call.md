# Pin the media backend for each call

The ordinary Meet Room link loads the meeting page. The page reads the site's route decision and mounts one Participant Connection implementation. The existing Meet implementation retains its Socket.IO client and recovery. The other implementation exposes connection state, nearby media, participants, and supported actions to the Meet UI through the SDK's snapshots and lifecycle. Track attachment and receiver demand are owned by the selected implementation. The page uses those capabilities to render controls. Suite continues to own capture preferences before joining, room policy and meeting presentation.

Every call on a site that Suite Cloud connects to Flock runs on Flock. A site without a connection uses Meet's own SFU. A call keeps the encryption it started with and reports it to late arrivals ([ADR 0019](0019-encrypt-flock-calls-in-the-browser.md)). Join and renewal revalidate the route server-side. Browser failure to load the SDK, reach the pinned route, or obtain authority is a visible failure.

Suite serializes route transitions with the Meet Room lock and stores the call pin before issuing authority. Suite does not ask the old SFU whether a room is still in use: a call that is running there when the site first uses Flock keeps its people, and anyone who joins later starts a new call on Flock. Deploy when no calls are running.

Suite derives grant identity and roles from its session or proof-bound guest lease and applies its existing admission and moderation rules. Waiting clients receive no media authority. Removal, ban, denial, and end are acknowledged only after the selected backend accepts the corresponding authority change. A device conflict is confirmed against the observed ownership generation, as in [ADR 0005](0005-single-participant-connection.md). Recovery keeps the original call and connection identity pinned and requests fresh authority from Suite.

The optional SDK is supplied by the configured deployment as a versioned browser module. The default Suite build remains independent of that package. Deployments enable only the capabilities implemented by their selected media backend.
