# Phase 6A · Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (native, no subagents, as Phases 3B to 5B). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everyone on a job can write to the office or John from the app, the office answers from one inbox, owners keep private channels, and a message nobody reads leads to an email.

**Architecture:** Conversations and messages are Postgres tables with no direct writes, and one function decides who is in a conversation; the tables, files, screens and alerts all ask it. An open conversation asks its own small address every 5 seconds, as Take payment does, and gets an answer only when something changed. The 5-minute cron queues the emails.

**Tech Stack:** Postgres (Supabase), React Router v7, TypeScript strict, Zod 4, Tailwind/shadcn (restyled), Vitest, Playwright. No new package.

**Spec:** `docs/superpowers/specs/2027-01-01-phase-6a-messaging-design.md` · **Mockups (locked):** `docs/design/2027-01-01-phase-6a-mockups/`

## Global Constraints

- Who is in a conversation has one definition, `conversation_reader(conversation, person)`. It answers false, never null. Owner and office are **not** in a private channel unless invited.
- Every existing file test passes with no change to its assertions. `files_select` never holds a sub-query (0032).
- Words up to 4,000 characters (trimmed and counted as 0033), up to 10 files, 25 MB each, JPG, PNG, WebP or PDF; a message has words, files or both.
- Edit and unsend: the writer only, within 60 seconds of sending by the database's clock. After that nobody changes or deletes a message.
- At most 30 messages a minute per person.
- No message's words, file name or channel name is ever in `audit_log`, `outbound_operations`, a notification, an email or a log line.
- Alerts: unread for 10 minutes, one email per person per conversation until they read it. Who gets one is spec §9's table.
- Homeowner emails only while `homeowner_messages_enabled` is on; nothing missed while it is off is sent later.
- "Sent" shows only after the server answers. The browser makes each message's id, so sending again never makes a second.
- Browser requests from a conversation never go through the router (a reload with no signal replaces the page).
- Writes through security-definer functions (`set search_path = ''`, revoked from public and anon); row rules wrap no-argument helpers in a sub-select; optional args `default null`; an audit decision for every table and column.
- Migrations 0055 and 0056 (Task 1), 0057 (Task 2), 0058 (Task 3), each applied by Chris at that task's end; an applied one is never edited. No branch, no commits: every task ends "Stop for Chris". Claude runs typecheck, lint, `npm test`, build; Chris runs `db:push:test`, `db:types`, `db:test`, Playwright, and commits.

## Review Focus

1. A phone loses signal just as Send is pressed, and the message did arrive: Try again shows one message, not two (Task 1 `the same id twice is one message`; Task 5 `a send whose answer was lost is one message after Try again`).
2. Two people write at the same moment: neither message is skipped by a screen that is already open (Task 1 `two sends at once are numbered in the order they can be seen`).
3. Someone is taken off a job with the conversation open and a photo on screen: the next check, send, and photo link are all refused (Task 1 `taken off the job loses the words and the files at once`; Task 5 `taken off the job while it is open`).
4. Someone types a long reply while new messages arrive: what they typed, and the place they scrolled to, stay put (Task 5 `a new message never touches what is being typed or moves the page`).
5. Homeowner emails are switched on after weeks of messages: no flood of old alerts (Task 3 `switching homeowner emails on sends nothing old`).

---

### Task 1: Conversations, messages and their files (migrations 0055, 0056)

**Files:** Create `supabase/migrations/0055_message_file_audience.sql` (only `alter type public.file_audience add value 'message'`), `supabase/migrations/0056_messages.sql`, `tests/isolated/messages.test.ts`, `tests/isolated/message-files.test.ts`, `tests/isolated/message-permissions.test.ts`, `tests/isolated/support/messages.ts`; modify `tests/isolated/audit-coverage.test.ts`.

**Interfaces — Produces:**
- `conversations` (`id`, `kind` one of `team`, `company`, `homeowner`, `direct`, `private`; `job_id`, `sub_company_id`, `person_id`, `name`; `version bigint`, `last_seq`, `cleared_seq`; `created_by/at`, `closed_at/by`). A check allows only the columns each kind needs; partial unique indexes give one per job (team, homeowner), per job and company, and per person. `job_id` is `on delete restrict`.
- `conversation_members` (private only: `conversation_id`, `user_id`, `added_by/at`, `removed_by/at`; one active row per person). Rows are never deleted by the app.
- `messages` (`id` from the browser, `conversation_id`, `seq`, `author_id` on delete set null, `author_name`, `from_office boolean`, `for_owner uuid null`, `body`, `sent_at`, `edited_at`, `unsent_at`). `refuse_message_change` refuses every update except words with `edited_at`, or words to null with `unsent_at`, within 60 seconds, and `author_id`/`for_owner` going null.
- `message_files` (`file_id` primary key, `message_id`, `place`, `name`). File names live here; `files.original_name` must be null when the audience is `message`.
- `conversation_reads` (`conversation_id`, `user_id`, `read_seq` forward only, `alerted_seq`).
- No direct grants on any of the five. Audited: `conversations` without `kind` and `name`, `messages` without `body`. Left out, with reasons: `conversation_members` (its rows keep who and when; the log would show every owner who is in a private channel), `message_files`, `conversation_reads`.
- `conversation_reader(p_conversation uuid, p_user uuid) returns boolean` (internal): an active profile whose company isn't removed, and by kind: `team` owner, office, active crew lead or crew of the job; `company` owner, office, people of that company while it is on the job; `homeowner` owner, office, active homeowners of the job; `direct` owner, office, that person while crew lead or crew; `private` active members only. `can_read_conversation(p_conversation uuid) returns boolean`: `app_role()` is not null and the caller is a reader.
- `send_message(p_id uuid, p_to jsonb, p_body text default null, p_files uuid[] default '{}', p_for_owner uuid default null) returns jsonb`. `p_to` is `{conversation}` or `{kind, job, company, person}`; the conversation is made with its first message. Answers `{ok:true, conversation, seq}`, or `{ok:false, reason}` with `too_fast`, `closed`, `nobody` (office writing where no outside reader is left), `files` (not the sender's, not ready, already used). `p_for_owner` must be an active owner, from outside the office, in `company`, `homeowner` or `direct`. The same id from the same writer gives the first answer again; from anyone else 42501. It takes the conversation's row lock before numbering, raises `version` and `last_seq`, and moves the writer's `read_seq`.
- `edit_message(p_id uuid, p_body text)`, `unsend_message(p_id uuid)` return `{ok}` or `{ok:false, reason:'too_late'}`. Unsend also deletes the message's `message_files` rows, so its files belong to no message.
- `mark_conversation_read(p_conversation uuid, p_seq bigint) returns void`, which also marks that conversation's notification read; `clear_needs_answer(p_conversation uuid, p_seq bigint) returns void` (owner, office; not private).
- `start_message_upload(p_file uuid, p_mime text, p_bytes bigint, p_sha256 text, p_name text) returns text` (the path; any signed-in role; at most 60 unsent at once). `can_create_file` refuses the `message` audience, and `files_mark_ready` leaves it out, so only the server marks one ready after checking it. `can_read_file` decides `message` files **before** the owner and office line: in a message, its conversation's readers; in none, the uploader only; a homeowner never gets an original photo. `files_select`'s uploader branch leaves out `message`.
- `delete_job` refuses a job with a conversation ("This job has messages. Keep it.").

- [x] **Step 1: Failing isolated tests.** `messages.test.ts`: `a conversation starts with its first message and there is only one`, `each kind is read and written by exactly who spec §10 says` (every role against every kind), `taken off the job loses the words and the files at once`, `put back, they see it again`, `a company taken off the job or removed loses it`, `the same id twice is one message`, `someone else's id is refused`, `two sends at once are numbered in the order they can be seen` (two connections), `edit and unsend work at 59 seconds and not at 61`, `only the writer can edit or unsend, owners included`, `the 31st message in a minute is refused`, `4,000 characters fit and 4,001 don't, emoji counted once`, `For John must be an active owner`, `a reply from the office answers it; so does No reply needed; a newer message asks again`, `office can't write where nobody is left to read it`, `a disabled person gets no, never null`, `a job with messages can't be deleted`, `no words, file name, channel name or kind in the audit log`. `message-files.test.ts`: `a file is its uploader's alone until it is sent`, `then it is its conversation's readers' alone: office can't open a private channel's file`, `someone else's upload can't be attached, nor one used twice`, `a homeowner never gets an original photo`, `nobody can mark one ready or make one directly`, `unsent files can't be opened by anyone else`, `every other audience reads as before`. `message-permissions.test.ts`: lists every function here with who may run it, and fails on a new one not listed (as `payment-permissions`).
- [x] **Step 2: Run** `npx vitest run tests/isolated/messages.test.ts tests/isolated/message-files.test.ts tests/isolated/message-permissions.test.ts` → FAIL.
- [x] **Step 3: Write** 0055, then 0056.
- [x] **Step 4: Run** them with `office-audience`, `audit-coverage`, `row-rules-once-per-query`, `jobs-customer`, `quick-jobs` → PASS. Typecheck, lint, `npm test`, build → exit 0. Stop for Chris: `npm run db:push:test`, `npm run db:types`, `npm run db:test` (Chris, 1 Jan 2027: applied, 250 passed).

**Built 1 Jan 2027, as the plan has it, with these details:**
- Messages are numbered per conversation from its own counter, not by an identity column, while the conversation is held. That is what stops a screen from skipping one.
- The column is `cleared_seq`, set only by No reply needed. Whether the office has answered is read from its messages that still stand (`conversation_answered_to`, `conversation_needs_answer`), so unsending the answer makes the question need one again.
- A file's name is kept from the moment it is uploaded: `message_files` starts with no message and `uploaded_by`. Unsending deletes the row, so nobody can open the file, its sender included.
- `files_select`'s uploader branch and `files_mark_ready` leave `message` out, so someone taken off the job loses the photos they sent too.
- `conversation_closed` is one check for a closed channel and one whose owners have all gone; `send_message` and `edit_message` answer `closed` for both.
- `conversation_readers` lists everyone in a conversation and who is office; `conversation_reader` and the alerts ask it.
- The generated types are in `app/lib/database.types.ts` already (made with the project's Supabase CLI from a throwaway database with every migration).

### Task 2: Lists, pages and private channels (migration 0057)

**Files:** Create `supabase/migrations/0057_message_lists.sql`, `tests/isolated/message-lists.test.ts`, `tests/isolated/channels.test.ts`; modify `tests/isolated/message-permissions.test.ts`, `tests/isolated/unread-flags.test.ts`.

**Interfaces — Produces:**
- `conversation_page(p_conversation uuid, p_known bigint default null, p_before bigint default null) returns jsonb`: `{unchanged:true}` when `p_known` is the current `version`; else `{id, kind, title, people, job, version, closed, can_write, homeowner_emails_off, messages}` with the latest 50, or the 50 before `p_before`. Each message: `{id, seq, author, role, mine, for_owner, body, files:[{id, name, mime}], sent_at, edited, unsent, seconds_left}`. An unsent one has no words and no files. Adding, removing or closing raises `version` too.
- `inbox_list() returns jsonb` (owner, office): every conversation but private ones, plus the caller's own channels: `{id, kind, title, sub, last:{author, mine, body, files, at}, needs_answer, for_owner, unread}`. Needs an answer first, oldest first; then newest first. `for_owner` is set while a message for that owner is newer than `conversation_answered_to`.
- `my_conversations() returns jsonb` (everyone else): the same rows for theirs, and a row with no `id` for each one they could start. `job_conversations(p_job uuid) returns jsonb` (owner, office).
- `message_targets(p_job uuid) returns jsonb` (owner, office): the job's team, each trade partner and the homeowners, with names; only those with someone to read it.
- `create_channel(p_name text, p_people uuid[]) returns uuid`, `add_to_channel(p_conversation uuid, p_user uuid)`, `remove_from_channel(p_conversation uuid, p_user uuid)`, `close_channel(p_conversation uuid)`, `channel_people(p_conversation uuid) returns jsonb`. Names 1 to 60 characters. Managing needs an active owner who is in the channel; anyone else gets the same "not found" as for a channel that doesn't exist. Removing the last owner is refused. With no active owner left, `can_write` is false and adding is refused.
- `my_unread_flags()` also answers `message_unread` (from `conversation_reads`, never from notifications).

- [x] **Step 1: Failing isolated tests.** `message-lists.test.ts`: `the oldest unanswered comes first`, `my list holds what I can start and nothing else`, `a trade partner never learns another company has a conversation`, `an unchanged conversation answers only that`, `an edit, an unsend and a removal each change the version`, `older messages come 50 at a time with none missed or repeated`, `reading on one device clears New everywhere`, `an unsent message shows no words in the list or the page`, `message_targets leaves out who can't read it`. `channels.test.ts`: `office and a second owner see no name, count or row, in any function or table`, `another owner's guess at its address gets not found`, `someone added sees what was said before`, `someone removed loses it at once`, `the last owner can't be removed`, `with its owner disabled or demoted it can be read and not written`, `closed: read, not written`, `office and crew can't make one`.
- [x] **Step 2: Run** → FAIL. **Step 3: Write** 0057. **Step 4: Run** with Task 1's list → PASS; checks → exit 0. Stop for Chris: apply, `db:types`, `db:test`.

**Built 1 Jan 2027, as the plan has it, with these details:**
- `inbox_list(p_find text default null, p_before timestamptz default null)` answers `{rows, older}`, not every conversation there is: all that need an answer, the caller's channels, and the 100 newest of the rest; 100 more before a time; or the first 100 whose job, company, people or channel name has the words. With 1,400 conversations the first version took 8 seconds; this takes 0.2. Finding is done in Postgres, so Task 6's `filterInbox` only picks among the rows it has.
- Rows give facts (`job`, `company`, `person`, `name`, `people`, `last` with counts of photos and PDFs, `waiting_since`, `for_owners`), and the app makes the titles and words.
- `conversation_for(p_to)` is for a conversation not started yet: its id once there is one, else what its screen shows. Asking starts nothing.
- A page's files carry their safe copies (`small`, `large`), and the page says which owners can be written to and whether homeowner emails are off (`conversation_rights`).
- What was said before someone had a login isn't New to them. Crew and trade partners aren't offered a finished job to start writing about; its homeowner is.
- Closing a channel can't be undone. People can still be taken out of a closed one, not let in.
- `my_unread_flags` runs as its owner now (nobody reads the message tables directly) and answers nothing to someone with no access.
- `tests/isolated/message-lists.test.ts` ends with years of messages and fails if a list gets slow.

### Task 3: Alerts (migration 0058)

**Files:** Create `supabase/migrations/0058_message_alerts.sql`, `tests/isolated/message-alerts.test.ts`; modify `app/lib/notification-kinds.ts`, `app/lib/email/templates.ts`, `app/lib/outbound/queue.server.ts`, `app/routes/api.cron.outbound.ts`, `tests/unit/notification-kinds.test.ts`, `tests/unit/outbound-render.test.ts`, `tests/unit/email-templates.test.ts`, `tests/integration/outbound.test.ts`, `tests/isolated/message-permissions.test.ts`.

**Interfaces — Produces:**
- Kind `message`, "When I get a message", every role. `send_message` raises it through `notify_conversation(p_conversation uuid, p_author uuid)`: one unread notification per reader, title "New message from X" or "N new messages from X", body the job's name or "Private channel", link `<area home>/messages/<id>`; it never calls `notify()`. Unsending the only unread message removes it; losing access removes that person's.
- `message_alert_due(p_conversation uuid, p_user uuid) returns bigint` (internal): the newest message that person should be emailed about, or null. Unread means: for office people, no active owner or office person has read it; for the owner it is For, that owner hasn't read it and the office hasn't answered since; for everyone else, they haven't read it. Owners stand in when no active office person takes these emails. Messages from outside the office go to the office side; in `team` also to the other crew; never to the other homeowner or to someone else in the same company.
- `queue_message_alerts() returns integer` (service role): for messages over 10 minutes old and newer than `alerted_seq`, moves `alerted_seq` on for everyone it considers, and queues the email only for people whose email channel is on, and for homeowners only while the switch is on. Key `message:<conversation>:<user>:<seq>`, template `message_alert`, payload `{companyName, recipientName, author|null, jobName|null, private, since, timezone, linkPath}`.
- `message_alert_still_due(p_key text) returns boolean` (service role), asked by `deliverDue` just before sending; no longer due is withdrawn, as homeowner messages are. `renderMessageAlertEmail(...)`: the mockup's two emails.
- The cron runs `queue_message_alerts` as its own `step` before `deliverDue`.

- [x] **Step 1: Failing tests.** Isolated: one test per row of spec §9's table, and `read by John, the office isn't emailed`, `For John: read by the office but not answered, John still is`, `no active office person, or none taking these emails: the owners`, `nothing before 10 minutes`, `one email until they read it, then one again`, `switching homeowner emails on sends nothing old`, `unsent, read or off the job before it leaves: withdrawn`, `ten messages are one notification, and its count is right`, `the queue holds no words, file name or channel name` (searched in the stored JSON for the test's own unique words). Unit: `the email says who and which job and never the words`, `a private channel's email names nobody and nothing`, `the link is built from PUBLIC_ORIGIN`.
- [x] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** with Tasks 1 and 2 → PASS; checks → exit 0. Stop for Chris: apply, `db:types`, `db:test`.

**Built 1 Jan 2027, as the plan has it, with these details:**
- The cron looks at each message once, when it is 10 minutes old (`conversations.considered_seq`). That is why nothing missed while homeowner emails are off goes out later.
- Who was emailed about what is in `message_alerts`, which nobody signed in can read; `conversation_reads.alerted_seq` is dropped. The queue's key is `message:<alert id>`, and a private channel's email has no writer, no job and a link to the list, since every owner can read the queue. An owner could still see that someone was emailed about a message, and when.
- An earlier email holds back the next only while it went out (or is about to) and something in it is still unread (`message_alert_stands`). One withdrawn, or whose message was unsent, doesn't.
- For the office, someone there reading or answering settles it, so an office person who never opens a conversation a colleague handles is still emailed about the next message.
- Nobody is emailed about what was said before they were put on the job or in the channel.
- Notifications follow the messages by trigger (`message_news`), so `send_message` didn't change. The office sees a trade partner's by company name. Writing in a conversation marks its notification read.
- `message_alert_due` answers one line (newest, how many, since when, who) rather than only the newest.

### Task 4: The server side and uploads

**Files:** Create `app/lib/messages.ts` (browser-safe shapes, words, sorting), `app/lib/messages.server.ts`, `app/lib/files/message-upload.server.ts`, `app/routes/api.messages.$conversationId.ts`, `app/routes/api.messages.send.ts`, `app/routes/api.messages.files.ts`, `app/routes/api.messages.unread.ts`, `tests/unit/messages.test.ts`, `tests/unit/message-upload.test.ts`, `tests/integration/messages.test.ts`, `tests/integration/support/messages.ts`; modify `app/routes.ts`, `app/lib/files/direct-upload.client.ts` (share `resizeForUpload` and the hash), `app/routes/api.cron.outbound.ts`, `tests/integration/support/identities.ts`, `scripts/clean-test-leftovers.ts`.

**Interfaces — Produces:**
- `MessageTarget = { conversation: string } | { kind: "team" | "homeowner"; job: string } | { kind: "company"; job: string; company: string } | { kind: "direct"; person: string }`; `messageTargetSchema`, `sendMessageSchema` (`id`, `to`, `body`, `files`, `forOwner`).
- `shapeConversation(raw)`, `shapeRows(raw)`: throw on any field not listed in Task 2. `agoLabel`, `previewOf(row)`, `peopleLine(conversation)`, `SEND_REFUSALS` (the words for each `reason`).
- `GET /api/messages/:conversationId?known=` → `{kind:"page", page}`, `{kind:"same"}` or `{kind:"gone"}`; `?before=` for older ones; `POST` with `intent` `edit`, `unsend`, `read` or `answered`. `POST /api/messages/send`. `GET /api/messages/unread` → `{unread}`. Every one answers JSON with `no-store`, a refusal included.
- `POST /api/messages/files` starts one (`startMessageUpload(ctx, input)` → `{fileId, signedUrl}`) and `{finish: fileId}` ends it (`finishMessageUpload(ctx, admin, fileId)`): the bytes must match the size, hash and type; photos get their two location-free copies, PDFs none; everything is marked ready at once by the server key, or nothing is.
- `unsendMessage(ctx, id)` then removes the stored files; what it can't remove the cron does. `sweepUnsentMessageFiles(admin, now)`: `message` files in no message for over 24 hours, objects first, then rows.
- Test clean-up: conversations, their messages, files, notifications and queued emails go before the job and its people, in `disposeIdentities` and `test:clean-leftovers`.

- [x] **Step 1: Failing tests.** Unit: `a page with an unknown field is refused`, `a photo alone previews as "2 photos", a PDF by "PDF", never its name in a notification`, `bytes that don't match are refused and removed`, `a PDF named .jpg is refused`, `a failure part-way leaves nothing ready`, `the sweep takes unsent files over a day old and never one in a message`. Integration: `a homeowner and a trade partner upload, send and open a photo`, `office can't open a private channel's photo by its link`.
- [x] **Step 2: Run** the unit tests → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; checks → exit 0. Stop for Chris: `npm run db:test`.

**Built 1 Jan 2027, as the plan has it, with these details:**
- A PDF's size (`MessageFile.bytes`, drawn in the locked `Partner` mockup) isn't in `conversation_page`; the server reads it from `files` as the person looking.
- `POST /api/messages/files` also takes `{ remove: fileId }`, for a file taken off before sending (`discardMessageUpload`): Postgres counts up to 60 waiting files a person and tells them to take some off.
- Removing files lets go of them first (`removeMessageFiles`), so the clean-up and a send at the same moment can't leave a message without its file's record.
- `answerInJson` (`app/lib/message-answers.server.ts`) is every address's way out: signed out is a 401 `{ signedOut: true }`, never a sign-in page; a failure is logged by its kind only.
- `titleOf(conversation, viewer)` and `peopleLine(conversation, viewer)` take who is looking; the office sees people, everyone else their job.

### Task 5: The conversation, for crew, trade partners and homeowners

**Files:** Create `app/components/messages/Conversation.tsx`, `MessageList.tsx`, `Composer.tsx`, `ConversationCard.tsx`, `app/lib/use-conversation.ts`, `app/lib/use-unread-messages.ts`, `app/routes/messages._index.tsx`, `app/routes/messages.$where.tsx` (both mounted in the three areas, as `areaPages`), `tests/unit/use-conversation.test.ts`, `tests/e2e/messages-crew.spec.ts`, `tests/e2e/messages-portal.spec.ts`; modify `app/routes.ts`, `app/lib/auth/nav.ts`, `app/lib/shell.server.ts`, `app/lib/notifications.server.ts`, `app/components/shell/LineIcons.tsx` (an envelope), `app/components/field/FieldShell.tsx`, `app/components/portal/PortalShell.tsx`, `app/components/shell/ContactOfficePanel.tsx` (Message the office above the phone number), `tests/unit/role-nav.test.ts`, `tests/unit/line-icons.test.ts`.

**Interfaces — Produces:**
- `/<area>/messages` lists; `/<area>/messages/<id>` opens one; `/<area>/messages/new?kind=&job=` is one not started yet, and goes on to the real one when it exists or is made. A homeowner's Messages opens the conversation of the project they have open (`?job=`).
- `useConversation(first: ConversationPage, opts)`: asks every `POLL_MS = 5_000` while the screen is looked at, at once on coming back or online; a failed or 15-second-old answer shows "Can't check for new messages" with the time of the last good one. Returns `{page, signal, gone, older, send, edit, unsend}`. `send` keeps the draft and its id until the answer says ok.
- `Conversation({ page, tone: "dark" | "daylight", owners, draftKey })`, used by every role. The message list is a log (`role="log"`); sending, failure and no signal are said in one status line that never leaves the page. Photos show the `w400` copy and open `w1600`; PDFs open in a new tab.
- Bars: crew Today, Messages, Notifications; trade partners and homeowners Home, Messages, Notifications. `useUnreadMessages(initial)` checks once a minute while the page is looked at.

It matches `Crew`, `CrewThread`, `Partner`, `Homeowner` and `States`. New messages scroll into view only when the person was already at the bottom; otherwise a "New messages" button shows. Files upload one after another with their progress, and Send waits for them.

- [x] **Step 1: Failing tests.** Unit: `a send whose answer was lost is one message after Try again`, `an older answer never replaces a newer one`, `an answer over 15 seconds old says it can't check`, `seconds left counts down and the buttons go at 0`. E2E: `crew write to the office and see the answer without reloading`, `crew write to John, and it says who will see it`, `a job team conversation`, `a trade partner sends a photo and a PDF`, `a homeowner writes, edits, then unsends`, `a failed send keeps the words and the files`, `a new message never touches what is being typed or moves the page`, `taken off the job while it is open`, `another person's conversation address says it isn't here`, `New shows in the bar and goes once read`.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/messages-crew.spec.ts tests/e2e/messages-portal.spec.ts tests/e2e/field-today.spec.ts tests/e2e/portal-home.spec.ts tests/e2e/portal-shell.spec.ts tests/e2e/sub-home.spec.ts tests/e2e/phone-width.spec.ts`.

**Built 1 Jan 2027, as the plan has it, with these details:**
- The behavior is in `app/lib/conversation-watch.ts`, with no React in it, so lost answers and timing are unit tested; `useConversation` is the thin React side. Files are `app/lib/use-message-files.ts` and `app/lib/files/message-upload.client.ts`.
- Words changed after a send whose answer was lost: if the first version had got through, the changed ones stay in the box as a message of their own, and it says so.
- One nobody has written in is asked for at `/api/messages/new?kind=&job=`, so it turns into the real one on an open screen when somebody else writes first.
- What is typed is kept in the browser tab (`sessionStorage`, under the person's id) until it is sent. Picked files aren't.
- `GET /api/messages/unread` answers `{ unread, notifications }`: reading a conversation reads its notification, so both New tags are checked together. `useUnreadMessages(nav, menu)` tags them.
- `data-fills` on a screen tells the shells to give it the whole space above the bar.
- The writing box stays at the bottom on a desktop; on a phone it follows the last message, and the page opens there, before its code runs (nothing said yet: at the top).
- Left for Task 6: `/office/messages`, so until then a message notification for owner and office opens a page that isn't there; `messages` in `AREA_SUBPAGES`; refreshing the lists while they are looked at.

### Task 6: The office inbox

**Files:** Create `app/routes/office.messages.tsx`, `office.messages._index.tsx`, `office.messages.$where.tsx`, `app/components/messages/Inbox.tsx`, `NewMessage.tsx`, `app/components/jobs/JobMessagesCard.tsx`, `tests/unit/inbox.test.ts`, `tests/e2e/messages-office.spec.ts`; modify `app/routes.ts`, `app/lib/auth/nav.ts` (Messages second, after Job map), `app/components/command/RailIcons.tsx`, `app/components/command/MoreSheet.tsx` (More says New for messages too), `app/routes/office.jobs.$jobId.tsx`, `app/lib/jobs.server.ts` (conversations read alongside the job), `tests/unit/role-nav.test.ts`.

**Interfaces — Produces:** `filterInbox(rows, show: "all" | "needs-answer" | "for-me" | "private")` and `inboxCounts(rows)` in `app/lib/messages.ts`. The filter is in the address (`?show=`). On a desktop the list stays beside the open conversation; on a phone each is its own page. The list refreshes every 15 seconds while looked at, through its own address. An owner's filter is "For John" with their own first name; office see every owner's.

It matches `Main`, `InboxPhone`, `ThreadPhone` and `Office`. The screen says who will see a new message before it is written. Homeowner conversations say "Homeowner emails are off" with the link to Settings · Leads (owners) while the switch is off.

- [x] **Step 1: Failing tests.** Unit: `filters and counts agree`, `finding asks the server once typing stops, and says when nothing matches`. E2E: `office answers crew, a trade partner and a homeowner from one screen`, `a reply shows who sent it`, `No reply needed clears it, a new message brings it back`, `For John shows only his`, `a new message in two steps, and it says who will see it`, `the job panel lists its conversations and starts one`, `on a phone it is in More, tagged New`, `homeowner emails off is said`.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/messages-office.spec.ts tests/e2e/command-shell.spec.ts tests/e2e/job-panel.spec.ts tests/e2e/job-map.spec.ts tests/e2e/phone-width.spec.ts`.

**Built 1 Jan 2027.** Also made: `app/lib/inbox-watch.ts`, `use-inbox.ts`, `InboxLine.tsx`, `/api/messages/inbox` and `/api/messages/recipients`. `filterInbox` and `inboxCounts` take who is looking as well. A job's conversations are read by `jobConversations` in `messages.server.ts`, not `jobs.server.ts`. Comparing with the mockups found two faults the tests had missed, each now with a test: a long message made the job panel wider than a phone, and on a desktop a long conversation's name and No reply needed scrolled out of reach. Left for Task 7: making and running private channels; the inbox already lists them.

### Task 7: Private channels on screen

**Files:** Create `app/components/messages/ChannelForm.tsx`, `ChannelPeople.tsx`, `tests/e2e/messages-channels.spec.ts`; modify `app/components/messages/Inbox.tsx`, `Conversation.tsx`, `app/routes/office.messages.tsx`, `office.messages.$where.tsx`, `app/lib/messages.server.ts`.

**Interfaces — Produces:** `channelSchema`; `createChannel(ctx, { name, people })`, `addToChannel`, `removeFromChannel`, `closeChannel`. Each reads the people back. People to pick are everyone active but the maker, with their role or company.

It matches `Channels`. Adding someone asks first and says what they will see.

- [x] **Step 1: Failing e2e tests:** `an owner makes one, and the people in it write to each other`, `office not in it see nothing in the inbox, the filter, or at its address`, `adding someone warns first, then they see what was said`, `removing someone while they have it open`, `the last owner has no Remove`, `closed: read, not written`, `crew and a trade partner find theirs in Messages`.
- [x] **Step 2: Implement.** **Step 3:** checks → exit 0. Stop for Chris: `npx playwright test tests/e2e/messages-channels.spec.ts tests/e2e/messages-office.spec.ts`.

**Built 1 Jan 2027.** Two routes of their own, `office.messages.channel.tsx` and `office.messages.$where.people.tsx`, rather than more in `office.messages.$where.tsx`. Not drawn, added here: closing asks first (there is no way back), and an owner can leave once there is another.

### Task 8: Permission proof, docs and sign-off

**Files:** Modify `tests/integration/permission-proof.test.ts`, `CLAUDE.md`, `CONTRACTOR-OS-BLUEPRINT.md`; create `docs/superpowers/handoffs/<sign-off date>-phase-6a-handoff.md`.

- [x] **Step 1:** Permission proof on Osborn Testing: every row of spec §10 and every leak in §11, each role against every new table, function and file, with a second owner.
- [x] **Step 2:** Self-review against the spec, the mockups and Review Focus; every finding fixed, test first.
- [x] **Step 3:** CLAUDE.md standing rules "Messages"; blueprint status and data model (`conversations` and its tables in place of `threads, thread_participants, messages, message_reads`; direct conversations are for crew); handoff.
- [x] **Step 4** (signed off by Chris, 1 Jan 2027): Chris: `npm run db:test`, the full `npm run test:e2e`, then spec §13's acceptance from an iPhone on the preview. The homeowner and email parts use his own addresses. Phase 6's own sign-off still waits on John's payment run.

**Built 1 Jan 2027.** The proof covers all six kinds of conversation for ten people, a second owner who isn't invited among them. The review's finding: a long conversation hid its name and the way back; fixed in `ConversationHeader` and the three shells.
