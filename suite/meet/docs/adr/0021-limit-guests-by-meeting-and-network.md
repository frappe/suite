# Limit guests by meeting and network

One IP address could bring 10 new guests an hour to the whole site. An office shares one address, so
the eleventh person there could not join a meeting. Opening a meeting link was limited to 10 a minute
from one address, which the same office could also reach.

## Decision

- One address may bring 200 new guests an hour to a meeting and 500 to the site. The first limit
  protects a host from a flood of guests, the second protects the site. A refused join counts towards
  neither, and a guest who returns with a valid session is not new.
- The limits are the same for a meeting with a waiting room. A whole office can wait there too. One
  address can therefore put 200 requests in front of a host.
- Guessing links is limited by itself. After 20 different wrong links in a minute, every link is
  refused until the minute is over, because refusing only wrong links would still show which ones work.
  A link is wrong when the meeting does not exist or the caller may not open it. Opening one wrong link
  many times counts once.
- Wrong links are counted by address for a guest and by user for someone signed in, so a guest who
  guesses does not stop signed-in people on the same network.
- The numbers are constants. An administrator should not have to know them before a large meeting.
- The refusal names the network as the reason and suggests another one. It does not give the limit.

## Consequences

- A guest who guesses can stop other guests on the same network from opening links for up to a minute.
- Only opening, routing and entering a meeting count wrong links. The other guest calls keep their own
  limits.
