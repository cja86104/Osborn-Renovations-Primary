# Phase 6A handoff · Messaging (1 Jan 2027)

Spec `docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md`, locked mockups
`docs/design/2027-01-01-phase-6a-mockups/`, plan `docs/superpowers/plans/2027-01-01-phase-6a-messaging.md`. Built
natively, task by task, with no subagents (Chris). The standing rules are in `CLAUDE.md`, under the lines that start
"Messages in Postgres", "Lock order for messages", "Message lists and channels", "Message alerts", "Messages on the
server", "Message screens", "The office inbox" and "Private channels on screen".

**Signed off by Chris on 1 Jan 2027.** `npm run db:test` and the permission proof's rerun are green. Whether the message
emails were seen arriving wasn't recorded.

## What is built

- **Owner and office:** Messages (`/office/messages`), second on the rail and in More on phones. Needs an answer first,
  For John, Private channels, No reply needed, New message in two steps, and a Messages card on the job panel.
- **Crew:** each job's team conversation, and one of their own with the office. **Trade partners:** one per job.
  **Homeowners:** one per project.
- **Writing:** words, and up to 10 photos or PDFs. Edit or unsend for 1 minute. A failed send keeps everything, and trying
  again never sends twice.
- **Private channels:** an owner makes one, adds and removes people, leaves it or closes it.
- **Alerts:** one notification per conversation, and an email after 10 minutes unread: to office staff, and to John for
  messages marked For John, or for all when no office person takes them.

## Migrations

| Migration | What | Osborn Testing |
| --- | --- | --- |
| 0055 | The `message` file audience | Applied |
| 0056 | Conversations, messages, reads and files | Applied |
| 0057 | The inbox, lists, a conversation's page, private channels | Applied |
| 0058 | Alerts | Applied |
| 0059 | Marking read takes its turn with sending | Applied |

Next migration: 0060.

## Chris's steps to sign off

1. `npm run db:test`: the permission proof has a new messages section.
2. The full `npm run test:e2e`, with the laptop left alone. Switch email off in Your account first.
3. Commit and push.
4. Switch email back on, then, from an iPhone on the Vercel preview, with his own addresses for the homeowner and office:
   - A crew member, a crew lead, a trade partner and a homeowner each message the office, one with a photo.
   - The office answers all four from one screen.
   - Signed in as one of them, open the address of another's conversation: it isn't there.
   - Leave two messages unread for 15 minutes, one marked For John. The office gets both; the owner gets only the marked one.
   - Make a private channel without the office person in it. Signed in as them, there is no sign of it.
   - A homeowner gets an email only while homeowner messages are on in Settings · Leads. Put that switch back afterwards.

Phase 6's own sign-off still waits on John's payment run (5A and 5B).

## Final review

A self-review by the author (no subagent, Chris's instruction) against the spec, the mockups and the plan's Review Focus.
Every Review Focus item has a test. The permission proof found no leak in the app or the database rules. What the review and the comparisons with the mockups
found, all fixed, each with a test:

- A conversation opens at its newest message, so a long one hid its name and the way back, on phones everywhere and on the
  crew's desktop. The name now stays at the top, and on a phone the company's bar scrolls away to make room for it.
- On the office's desktop, No reply needed scrolled out of reach the same way (Task 6).
- A long message made the job panel wider than a phone (Task 6).

Chris's browser runs found two more: a tap lost as the page woke up (Task 5), and a send that answered with an error because
it and marking read waited on each other in Postgres (0059).

## Known limits

- The phone's inbox has no search box, as drawn. New message finds a job or a crew person.
- Nobody signed in can read a channel they aren't in. Whoever runs the database (Allen Code Co) could, as with everything.
- The history says that a message was sent, when and by whom, never its words, and never that a conversation is private.
  An owner reading the raw history through the API (no screen shows it) could still notice messages that belong to no job
  or person, and guess there is a channel. The spec accepts this (§11).
- **Not explained yet:** in the full browser run of 1 Jan one job page never answered within 22 s, after a contract was
  countersigned. The signature itself was saved. The same page took 31.7 s on 28 Dec and 16 s on 29 Dec, before messaging.
  Since the sign-off (1 Jan 2027) a read that gets no answer is given up after 10 s, asked once more for 15 s, and then the
  page says so with Try again. Saves are never cut short or repeated, so one that stalls still waits.
- Someone taken off a job or out of a channel gets nothing new from the app at once. A file they had **already opened** can
  still be fetched again for a while by someone who knows how to ask Supabase directly: it keeps a copy for them until their
  sign-in token runs out, or behind a link they kept. They could have saved that file anyway.
- No texts, no voice notes and no sending while offline: voice and offline come with the field app (Phase 8).

## Before John uses it

- Migrations through 0059 on the production project.
- An active office person who takes "When I get a message" emails. Without one, every unread message emails the owners.
- The company phone in settings. It is what "Call the office" dials.

## Next

Chris decides: the rest of Phase 6 (the homeowner portal's home, documents, photos), or 5C once he has met John.
