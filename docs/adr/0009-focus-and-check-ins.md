# 0009. Focus sessions you start, and gentle check-ins

Status: accepted. Built and tested on the scripted assistant; no real Claude call has been made.

## Context

Phase 7c adds a timer she keeps for you and, for a session you started that runs long, a few gentle words from her. The plan's rules apply (1.3: no inferring productivity; decision 6: check-ins are on by default, rate-limited, with quiet hours and snooze), and so do the privacy requirements: nothing is read from what you do, and nothing is kept that you did not choose to keep. A check-in is an offer, never a scold.

The smallest shape that meets this: one main-owned focus state, one pure policy, a scheduler built like the reminder scheduler, two tools, a tray submenu, a chip, and one desktop-only page.

## Decision

### The data

| What | Where | Shape |
|---|---|---|
| The session | `kv`, `orca.focus`, main-owned shared key | `{ state: 'off' }` or `{ state: 'on', startedAt, endsAt }`, with `endsAt` a time or `null` for until-I-stop |
| Check-in settings | `kv`, `orca.check-ins`, main-owned | `on` (default on), `perDay` 1, 2 or 3 (default 2), quiet hours `from` and `to` as minutes after local midnight on a 30 minute grid (default 22:00 to 08:00, may wrap midnight, equal ends mean none), `snoozedUntil`, and `unreadable` when ORCA could not read what was stored |
| Her line, while it waits | `kv`, `orca.focus-line`, main-owned | `{ id, kind: 'end' or 'check-in', text, session }` or `null` |
| What she has said | `kv`, `shell.focus.runtime`, main-only | the local day and its check-in count, and for the running session when she last spoke and whether the end line was shown |

Being over time is derived from `endsAt` and the clock, never stored. Every value is parsed where it is read, and damage can never make her speak more often. A damaged session is no session. Check-in settings with any part that cannot be read turn check-ins off and keep the parts that can be read, and the `/focus` page says so in one line until the person changes a setting, as the privacy page does for its own. A damaged count reads as today used up. The count survives a restart, so restarting never resets the limit; "today" is the local calendar day. The line is cleared at every start: it is a question for the moment it was asked, and a restart would otherwise offer buttons that act on nothing.

ORCA keeps no totals, streaks or history of sessions. A start or end joins the last-20 context log with its source (`tray`, `companion`, `world`, `tool`, or `notice` for a notification button) and is left out while context is paused, exactly as a mode change is, so the log shows when sessions started and ended until it is cleared. Her notes about a running session, and the tool calls that started or ended one, stay with that conversation until it is deleted. There are no lengths or timeline entries. Nothing reads activity.

### One pure policy

`nextCheckIn(focus, settings, spoken, now, timing)` returns the next time she may check in, or null. It is 60 minutes after the planned end, or 90 minutes into a session with no end, or 60 minutes after the last thing she said about that session; it then waits for the daily limit (the next local midnight), for a snooze and for quiet hours, in that order. Quiet hours are judged at that time or at now, whichever is later. A check-in that fell due while the machine slept, while a snooze or the limit held it, while check-ins were off or while ORCA was not running shows the moment it is let through, so quiet hours must hold at that moment. A blocked check-in becomes one later time, so it never piles up into several. `nextAction` adds the planned-end line, which wins a tie and is held back by nothing: it is the timer you asked for, so it shows in quiet hours, while snoozed and past the limit, and does not count. Dates are built with local calendar arithmetic (`new Date(y, m, d + 1)`), so a 23 or 25 hour day needs no special case; the tests run in Europe/Berlin across both changes.

The policy takes `lastSpokeAt` as well as the four arguments the plan named, because "at least 60 minutes after the last" needs it. Her end line sets it too, so a late end line (the machine slept) pushes the first check-in a full gap after it, and one wall-clock jump past both times says one thing, not two.

### The scheduler

Like the reminder scheduler: one timer aimed at the policy's next time and re-armed after every change, a coarse periodic check every minute, and a re-check on `resume` and `unlock-screen`. She is recorded as having spoken before her line is shown, so a jump past a planned end and a check-in time fires one line, and the next comes a full gap later. At start it shows a planned end that came while ORCA was not running (late) and not one that was already shown.

`ORCA_E2E_FOCUS_MINUTE_MS` sets how long a minute lasts in main's focus and check-in timing: the session's length, the 60 and 90 minute waits, the gap and the one hour snooze. Only a whole number from 1 to 60000 counts. Quiet hours and the daily limit follow the real clock, and the chip and page still count real minutes, so under it they show "1 min left" for a short while.

### Where she speaks

Her line is a main-owned key, so every window has it in its first snapshot and follows changes with no new channel: low in the compact companion, below her face and above her buttons, above the expanded chat, and at the top of every world page. It carries its own buttons (**Keep going** and **Take a break** at the planned end; **Take a break**, **Keep going** and **No more today** for a check-in) and goes away when it is answered in any window, or the session ends. An answer names the line's `id`, so a button on a line that was answered, replaced or belongs to an ended session does nothing, and main takes only an answer the showing line offers. When her companion is not shown, the same buttons go on a desktop notification (GNOME Shell supports actions, and reminders use them); a click shows her. The notification leaves no inbox entry, because a line is a question for the moment it was asked.

Check-in words are one of four fixed lines in her voice, chosen by the day's count, with no request to Claude or OpenRouter. **No more today** snoozes check-ins until tomorrow morning, which is 08:00 on the next calendar day, even just after midnight, as it is for the privacy pauses. A planned end still shows. A 1 hour snooze would change nothing on her line, because a check-in already waits an hour after she last spoke. The page keeps the plan's snooze, with 1 hour, Until tomorrow morning and Resume.

### Starting and ending

The tray, the chip, the `/focus` page and her tools all go through main. `start_focus(minutes)` takes a whole number from 5 to 180, or null; `end_focus()` takes nothing. The tool schemas are strict, every input is parsed before a tool runs, and the range is checked again in main. IPC arguments are parsed the same way: a length outside 5 to 180 starts nothing, a check-in field that is not an offered value is dropped, a snooze is one of three words, and an answer is one of the three button names. Starting replaces a running session; ending with none running does nothing. Unlike `set_mode`, the tools work while context is paused: a timer you asked for, like reminders.

The chip offers its four lengths as buttons behind **Focus…**, not as a select. A closed select changes its value on an arrow key, and here a new value starts a session. Escape closes the choices and returns focus to **Focus…**. The chip marks that Escape as answered, and her voice leaves an answered Escape alone, so it does not also cancel what she is doing. Choosing moves focus to **End focus**, and **End focus** moves it back. A screen reader hears the chip's and the page's countdown only when the time is up, and her line's words arrive in a live region that is already in the page.

### What she is told

While a session runs, the per-turn note carries one line (`Focus session: started 09:10, 50 minutes, 20 left.`, `12 over`, `time is up`, or `until they stop`). The line goes with modes on or off. While context is paused it is left out and nothing is logged, and the session still runs and shows. Notes already in the conversation keep their line until a new conversation. The frozen prefix only grows by the two tools, and the persona goes to version 5: offer a session when asked for help focusing and never start one unasked, keep replies short while one runs, and "I'm stuck" is a conversation, not a timer or a reason to check in later. Proactive check-ins from memories or moods are not built.

## Consequences

- The privacy page says what is kept (the session, the settings, today's count, the context log's starts and ends, her notes in a conversation) and what goes to Claude, or to OpenRouter if the person chose it (one line about a session), names everything she says on her own, and links to the settings. The chat's notice names the focus line too.
- Check-ins fire only from a session you started and the clock. Nothing about how you work can make her speak.
- Her line offers No more today, not the plan's 1 hour snooze, which would change nothing there. The plan's snooze is on the page.
- 7d and 7e find nothing here to rework: they add context sources, not timers.
