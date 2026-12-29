# Limit guests by meeting and network

One IP address could bring 10 new guests an hour to the site, so the eleventh person in an office could
not join. One address may now bring 200 an hour to a meeting and 500 to the site. A refused join does not
count, nor does a guest who returns with a valid session. Meetings with a waiting room have the same
limits, because a whole office can wait there too. The numbers are constants, so nobody has to know them
before a large meeting.

Opening links was limited to 10 a minute, right or wrong. Now 20 different wrong links in a minute stop
every link until the minute is over. Refusing only wrong links would still show which ones work.

## Consequences

- One address can put 200 requests in front of a host.
- A guest who guesses can stop other guests on the same network for up to a minute. Signed-in people are
  counted by user, so they are not affected.
- Only previewing, routing and entering a meeting count wrong links.
