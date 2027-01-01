# Meeting chimes

Status: accepted

Scope: the short sounds Meet plays during a call. Toasts and prompts keep their
own rules.

- All chimes share one key and one family of struck, wooden sounds. Sounds that
  happen often are the quietest.
- Routine chimes are chat and polls, raised hands, and the first person to join
  you. At least 10 seconds separate two routine chimes. A chime that arrives too
  soon is dropped, never queued.
- Important chimes are the lobby knock, being let in, and recording starting or
  stopping. Routine limits do not hold them back.
- Chat and polls chime once per conversation, and again only after 30 seconds
  without a message. If a limit drops the chime, a later message can still play it.
  They chime only while chat is closed.
- Raised hands chime only for hosts, co-hosts and people who are presenting, and
  never for your own hand.
- Joining chimes only when you were alone. The same person returning within 10
  seconds does not chime. Nobody leaving chimes.
- The lobby knock plays for hosts and co-hosts, including for people already waiting
  when a host enters. Knocks are at least 10 seconds apart. Someone who arrives
  sooner is announced when that time is up, unless they are no longer waiting. If
  someone still waits 20 seconds after a knock and Meet is not in focus, it repeats
  once. In a busy meeting both times are one minute. Nothing knocks while the
  connection is being restored, or before the lobby is read again afterwards.
- In a busy meeting, with more than 15 people, chat and polls are silent, and
  raised hands and lobby knocks play at most once a minute. Until the number of
  people is known, the meeting counts as busy.
- While you present, chat, polls and joining are silent.
- While the Meet tab is hidden, each routine chime plays once until you return.
- People already present, and a recording already running, do not chime when you
  enter or reconnect.
- Sound is unlocked by the first click or key press in Meet, because browsers can
  refuse audio that starts without one.
- Chimes play through the speaker chosen for the call where the browser supports
  it for generated audio, and through the default speaker elsewhere.
- Settings turn off all chimes, or lobby requests, chat and polls, raised hands
  and joining separately. Being let in and recording follow the main setting only.
  The choices are kept per browser and default to on.
