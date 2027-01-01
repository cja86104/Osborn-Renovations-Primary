# Phase 6A · Messaging · Design

Status: **approved by Chris** (1 Jan 2027, with the calls in §14). Mockups locked 1 Jan 2027
(`docs/design/2027-01-01-phase-6a-mockups/`). Plan: `docs/superpowers/plans/2027-01-01-phase-6a-messaging.md`. Blueprint: Phase 6 · Messaging (every role). Next migration: 0055. Phase 6 is split: 6A is messaging, 6B is
the rest of the homeowner portal. 5A and 5B stay unsigned until the test payments with John.

## 1. Intent

Anyone on a job can reach the office or John from the app, without personal phone numbers or texts that nobody else can find
later. What was said stays with the job. John and his office see every conversation in one place and can tell at a glance
which ones still need an answer.

## 2. Goals, non-goals, anti-goals

**Goals**
- Crew, trade partners and homeowners can write to the office from an iPhone in a few taps.
- Owner and office share one inbox, with what needs an answer first.
- John can be written to directly, and the office sees it too.
- John can keep private channels that only invited people can open.
- A message nobody reads leads to an email, not silence.

**Non-goals**
- Texts (email only for now, Chris 30 Dec), push notifications, calls, voice notes and sending with no signal (Phase 8),
  AI replies (Phase 13), reactions, typing signs, "seen by" lists, searching the words of messages.
- Crew, trade partners or homeowners writing to each other privately.

**Anti-goals (a failure even if it works)**
- Anyone reading a conversation, a file or even the name of a private channel that isn't theirs.
- "Sent" on the screen for a message that wasn't saved, or the same message sent twice.
- John emailed about every message on every job.
- Someone taken off a job still reading it.

## 3. Decisions

| # | Decision | By |
| --- | --- | --- |
| 1 | Every role can message; photos and PDFs; edit or unsend for 1 minute | Chris, 8 Dec |
| 2 | Private channels made by an owner, seen only by the people invited | Chris, 8 Dec |
| 3 | A message to John also lands in the office inbox | Chris, 30 Dec |
| 4 | Alerts by email only, after 10 minutes unread | Chris, 8 and 30 Dec |
| 5 | Messages to the office that nobody reads are emailed to office staff only. John is emailed only for ones marked For John, or for all of them when there are no office staff | Chris, 1 Jan |
| 6 | The rest of the 30 Dec outline: one inbox, who sees which conversation, checking every few seconds, homeowner emails behind their existing switch | Chris, 1 Jan |

## 4. Approaches considered

- **A. Our own tables, and an open conversation asks for news every few seconds (chosen).** The way Take payment already works.
  Every rule about who sees what stays in Postgres. The cost: a message takes a few seconds to appear.
- **B. The same tables with a live connection (Supabase Realtime).** Messages appear at once, but it is a second road to the
  same data that must be locked down for every role, and phones drop it when the screen sleeps. It can be added later
  without changing the tables.
- **C. An outside chat service.** Quick to start, but the job's record would live elsewhere, with a monthly bill and a second
  list of who may see what.

## 5. The conversations

| Conversation | How many | Who reads and writes, besides owner and office |
| --- | --- | --- |
| Job team | One per job | Crew leads and crew on the job |
| Trade partner | One per company per job | That company's people, while the company is on the job |
| Homeowner | One per job | The homeowners on the job |
| Direct | One per crew lead or crew member | That person |
| Private channel | As many as owners make | Only the people invited. **Owner and office are not in it unless invited** |

- A conversation starts with its first message. Until then nothing is stored.
- Access follows the job. Taken off it, a person loses its conversations and files at once; put back, they see them again.
- Someone who joins a job sees its earlier messages, as they are part of the job's record.
- A finished job's conversations stay open, for warranty questions.

## 6. What owner and office see

**Messages** is a new screen (`/office/messages`), on the desktop rail and in More on phones, tagged New when something is unread.

- The list shows who or which job, the kind, the first words of the last message, who wrote it and when.
- **Needs an answer** comes first, oldest first: conversations whose last word came from outside the office. A reply clears
  it. **No reply needed** clears it too, for a "thanks".
- Filters: Needs an answer, For John, All, Private channels. A box finds a conversation by person or job name.
- A reply shows the name of whoever sent it, never just "the office".
- A new message can be started to a job's team, a trade partner or homeowners on a job, or one crew person.
- The job panel gets a **Messages** card with that job's conversations.

**Private channels** are listed apart. An owner makes one with a name and invites people. Adding someone says plainly:
"They will see everything already in this channel."

## 7. What everyone else sees

**Messages** joins the bar for crew, trade partners and homeowners, tagged New when something is unread.

- **Crew:** each job's team conversation, and The office.
- **Trade partners:** one conversation per job with the office. They never learn which other companies have one.
- **Homeowners:** one per project, following the project they have open.
- Any private channel they were invited to.

In a conversation with the office (all but Job team and private channels), the box has **To: The office** or **To: John**,
with the real names of the active owners. With an owner chosen it says "John and the office will see this."

The company's phone number stays where it is today, for anything urgent.

## 8. Writing and reading

- Text up to 4,000 characters, and up to 10 photos or PDFs, 25 MB each. Files go straight from the phone to storage, one
  after another, as lead photos do. JPG, PNG, WebP and PDF.
- What was typed stays in the box until the server says it is saved. A failed send says so and offers Try again. Trying
  again never makes a second copy: each message carries its own id from the phone.
- **Edit or unsend for 1 minute**, by the database's clock. An edited message says Edited. An unsent one leaves "Message
  unsent" and its words and files are removed. After that minute nobody can change or delete a message, John included.
- An open conversation checks for news about every 5 seconds while it is on the screen, and stops when it isn't. The New
  tag is checked about once a minute. With no signal it says it can't check, and keeps what is there.
- Opening a conversation marks it read for that account on every device.
- At most 30 messages a minute per person, counted in Postgres.

## 9. Alerts

**In the app:** a new message raises one notification per conversation for each person in it, except the writer. Further
messages refresh that one until it is read, so ten quick messages are one line and not ten.

**By email,** from the job that already runs every 5 minutes, so 10 to 15 minutes after the message:

| Message | Who is emailed |
| --- | --- |
| To the office | Each active office person, if no owner or office person has read it |
| To the office, marked For John | The same, and John, unless he has read it or someone has answered |
| To the office, when no office person is active or takes these emails | The owners |
| From the office | The people it was written to who haven't read it |
| In a job's team conversation | Crew on the job who haven't read it, and the office as above |
| In a private channel | Members who haven't read it |

- One email per person per conversation until they open it. A busy conversation doesn't send a stream.
- The email says who wrote and about which job, with a link. It **never holds the message's words or files**. For a private
  channel it says only "You have a new message", with no channel name.
- Each person's own email choice is respected, under a new choice "When I get a message". Nothing goes to someone who has
  lost access, or about a message that was unsent or read before the email left.
- Homeowner emails follow the homeowner messages switch. While it is off they see New in the portal only, and the office's
  screen says "Homeowner emails are off" on that conversation. Nothing held is sent later.

## 10. Who can do what

| | Owner | Office | Crew lead, crew | Trade partner | Homeowner |
| --- | --- | --- | --- | --- | --- |
| Read and answer the office inbox | Yes | Yes | No | No | No |
| Job team conversation | Yes | Yes | On that job | No | No |
| Trade partner conversation | Yes | Yes | No | Own company, on that job | No |
| Homeowner conversation | Yes | Yes | No | No | On that job |
| Direct conversation | Yes | Yes | Their own | No | No |
| Make a private channel, invite, remove, close | Yes | No | No | No | No |
| Read a private channel | If invited | If invited | If invited | If invited | If invited |
| Edit or unsend | Their own message, for 1 minute, every role | | | | |

Postgres enforces every row, not only the screens.

## 11. Keeping private channels private

Today three places would give a private channel away, so each gets its own rule:

1. **Files.** `can_read_file` lets owner and office open every file before it looks at anything else. Message files get their own
   audience, checked **before** that line: you can read the file if you can read its conversation.
2. **History.** Every owner can read the audit log. It records that a message was sent, edited or unsent, by whom and when,
   never its words, a file's name or a channel's name.
3. **The email queue.** Every owner can read it too. Queued message emails hold no words and no channel name.

- Only an owner who is in a channel can manage it. Another owner isn't told it exists.
- A channel always keeps an owner: the last one can't be removed. If that person is disabled or stops being an owner, the
  channel becomes read-only for its members and nobody new is let in.
- Closing a channel makes it read-only. Channels aren't deleted.
- **The limit:** this keeps channels private from everyone using the app. Whoever runs the database (Allen Code Co) could
  still read them, as with everything in it.

## 12. Data and server (migrations 0055 on)

- 0055 adds the `message` file audience alone, since Postgres can't use a new value in the migration that adds it (as 0022).
- `conversations`: kind, and only the job, company or person that kind needs, with one per combination by unique index.
  `conversation_members`: private channels only; every other audience is worked out from the job, so it can't drift.
  `messages`: writer, words, For which owner, sent, edited and unsent times. `conversation_reads`: one row per person.
  Message files are ordinary `files` rows tied to their message.
- One function, `can_read_conversation(id)`, is the only definition of who is in. The tables, files and alerts all ask it. It answers
  false, never null.
- All writes go through security-definer functions; no direct grants. Every table and column gets its audit decision in the
  same migration.
- `notify()` queues its email at once, so messages don't use it. The cron's new step queues what is 10 minutes old and unread,
  and delivery checks again just before sending.
- An upload is readable only by its uploader until the message is sent. The cron removes ones never sent after a day.
- Homeowners get only the location-free copies of photos, as everywhere.
- `delete_job` refuses a job with any conversation: it is a record to keep.

## 13. Tests and acceptance

- Isolated database tests: every row of §10 for reading, writing and files; each leak in §11, including a second owner; the
  1-minute limit; someone removed from a job or a channel in the middle; the same send twice; every row of §9's table.
  Every existing file test passes unchanged.
- Unit tests: the words of each state, what the inbox puts first, and that no email or notification holds a message's words.
- Browser tests, iPhone and desktop: each role writes to the office and gets an answer; a photo and a PDF; edit and unsend; a
  failed send keeps the words; a private channel that office can't see.
- The bars and area layouts change, so the full `npm run test:e2e` runs at sign-off.

**Acceptance.** From an iPhone, a crew member, a crew lead, a trade partner and a homeowner each message the office. The
office answers all four from one screen. None can open a conversation that isn't theirs, even by typing its address. A
message marked For John, left unread, emails John; an unmarked one emails only the office.

## 14. Calls made here, approved with the design

1. A For John message emails the office staff as well as John, since either can answer it.
2. If every office person has switched these emails off, the owners get them, so a message is never left unheard.
3. Emails never hold the message's words. People open the app to read it.
4. The history keeps who edited or unsent a message and when, not the old words. Keeping the words would show private
   channels to every owner.
5. People who join a job or a channel see what was said before.
6. Trade partners and homeowners write about a job. Only crew have a conversation that isn't about one.
7. On John's phone, Messages sits in More, tagged New, because the bar was set as Home, New projects, More (10 Dec).

## 15. Before the build

1. Chris approves this design.
2. Mockups, locked before any code: the office inbox (phone and desktop), a conversation (phone and desktop), the crew, trade
   partner and homeowner lists, writing with files and its failed state, private channels, and the job panel's card.
3. The plan, approved by Chris. Native execution, no subagents.

## 16. Left to the builder

Function names, the task split, exact timings near those given, and exact wording within the house style.
