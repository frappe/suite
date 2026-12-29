# Limit guests by meeting and network

One IP address could bring 10 new guests an hour to the site, so the eleventh person in an office could
not join. One address may now bring 200 an hour to a meeting and 500 to the site. A join that Suite
refuses does not count, nor does a guest who returns with a valid session. Meetings with a waiting room
have the same limits, because a whole office can wait there too. The numbers are constants, so nobody has
to know them before a large meeting.

Opening links was limited to 10 a minute, right or wrong. Now 20 different wrong links in a minute stop
every link until the minute is over. Refusing only wrong links would still show which ones work.

The limits per minute on previewing, joining, asking for the call's status and exchanging encryption keys
are shared by the guests of one address too. They now fit 500 guests who wait and ask every two seconds.
Status, chat and key requests check the guest's session before the meeting, so these higher limits do not
help to find meetings.

## Consequences

- One address can put 200 requests in front of a host.
- A guest who keeps guessing keeps other guests on the same network out, also those who return. Guests in
  the call stay in it. Signed-in people are counted by user, so they are not affected.
- Only previewing, routing and entering a meeting count wrong links.
