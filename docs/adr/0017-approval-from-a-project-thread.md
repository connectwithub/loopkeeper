# 0017. Approval from a Claude Projects thread

- Status: accepted
- Date: 2026-12-09
- Amended: 2026-12-10 (the slash path no longer counts `sdk` as the person, which closes the last Open item; see [ADR 0018](0018-only-the-person-approves.md))

## Context and Problem Statement

A Claude Projects thread can run its session on the person's own machine. That session is a local Claude Code session, so loopkeeper's gates apply to it. But a gate can't be approved from there:

- Slash commands do not run in a project thread. Each thread message reaches the session as a prompt with slash commands skipped, so `/lk approve` typed in the thread never reaches `command.run`.
- The thread's session is not listed in the desktop app, so the person can't open it there to press a card or type the command.

A held commit or push therefore stays held, and the person has no way to say yes from where they are talking to Claude.

What was observed on Claude Code 2.1.325 (2026-12-08). A thread message arrives at `prompt.submit` with the origin kind `bridge` (or `composer`), the person's own kinds. Its text is a `<wake reason="mention" …>` envelope written by the server. The envelope holds a `<project …>`, sometimes a `<thread …>` around the message, and one `<message …>` element with the attributes `trigger="true"`, `from="human"`, `trust="principal"`, an `author-id`, an `id`, `sent-at` and `mention`. After the project there may be a `<system-note>`. The message's body is the text the person typed. A coordinator relay and an external event use other elements (`<relay>`, `<event>`, `reason="external-event"`).

## Considered Options

1. Leave it. The person approves from the machine.
2. Approve when any prompt contains `/lk approve`.
3. Read the envelope strictly, and apply a message that is exactly the command, from the person's own origin, through the command's own code. Report the outcome to the model as context on that message.
4. As 3, but report the outcome with a carry-on prompt, as [ADR 0012](0012-continue-after-approval.md) does.

## Decision Outcome

Chosen option: 3. Option 1 leaves the gate unanswerable from the thread. Option 2 would let a quoted command, a plugin's prompt or pasted text open a gate. Option 4 starts a second turn the person did not type, though their message is already starting one.

- Where: the stage's `prompt.submit` hook applies `/lk approve`, and a new gates `prompt.submit` hook applies `/lk gates ship ok`. The parser is `threadCommandOf()` in `plugins/loopkeeper/hooks/lib/threadApproval.ts`.
- What counts: the prompt is a single `<wake>` envelope (nothing before or after it, one `<wake>`, no `<relay>` or `<event>`, not `reason="external-event"`). It holds exactly one `<message>`, whose tag names no attribute twice and has `from="human"`, `trust="principal"`, `trigger="true"` and an `id` of letters, digits, `_` and `-`. The body is exactly `/lk approve`, `/lk gates ship ok`, `/loopkeeper approve` or `/loopkeeper gates ship ok`. Spaces, tabs and line breaks around and between the words are folded; nothing else is. The match is case-sensitive, and a no-break space or an entity does not match.
- Origins: only `bridge` and `composer`. `sdk` is left out, though the slash path counts it as the person: a prompt another Claude session writes into a session arrives as `sdk`. A plugin's prompt (with or without `asUser`), a peer's message, a relay, a task notification, a scheduled trigger, a channel message and an unclassified prompt are refused. Tool output never reaches `prompt.submit`.
- The same code: `/lk approve` runs `approveGate()`, so a waiting request is answered first, then the gate or the gate ahead, as typed. `/lk gates ship ok` runs `gatesCommand(['ship', 'ok'], fromPerson = true)`.
- Once: each message id is claimed before it is applied. Claimed ids are kept in an atom (`stageThreadApplied`, `gateThreadApplied`) and in the store per session (`loopkeeper:stage:threadApplied:<session>`, `loopkeeper:gates:threadApplied:<session>`), the newest 20. A replayed or resumed message is reported as already applied and changes nothing.
- What the model is told: one fixed sentence of context on the person's message: `loopkeeper: this project-thread message is the session owner's /lk approve (slash commands do not run in project threads), so loopkeeper ran it before this turn: <outcome>`, then `Carry on with the task from where you stopped.`, or the gates' carry-on text after a ship ok. The prompt's text is unchanged and no prompt is submitted. An applied approval that changed something clears a carry-on prompt an earlier approval left waiting (`stageContinuePending`), since the person's message already starts the turn.
- A refusal: an envelope that would otherwise count but fails a check (origin, trust, trigger, id, more than one message) adds one sentence of context naming the reason and the origin, and a debug log line. No gate changes. A message whose body is not exactly the command is not a command and passes on with no context.
- A failure: if applying the command throws after its message was claimed, the model is told that it failed and that the person should send it again as a new message or run it in the session itself. The message stays claimed, so a replay applies nothing.
- The Ship approval: an applied thread command does not spend it, as a slash command does not. Any other thread message from the person does.

### Consequences

- Good: the person can approve a held gate from the thread, with the same outcome as the command.
- Good: it fails closed. If the server changes the envelope, the parser finds no command or refuses it, and nothing is approved. The person can still approve in the session itself.
- Bad: it depends on an envelope format that is not a documented interface. `plugins/loopkeeper/tests/thread-approval.test.ts` pins the shapes seen, the look-alikes and the refusals.
- Bad: `trust="principal"` was seen only in a project with one member. It is taken to mark the session's owner; in a shared project, another member's message should carry another value and is refused, but that was not observed.
- Open: whether a message Claude itself posts to a project thread, from this session or another one, comes back as `from="human"` with `trust="principal"` was not checked. If it did, the gated model could approve its own gate, so the live check must try it and see it refused. A plain Remote Control session (not a project thread) was not tested. Approval through the remote-control daemon's own channel is out of scope.
- Open: the tests run against a stub engine. That the context added in `prompt.submit` reaches the model was not checked live; if it did not, the gate would still open, but Claude would not be told.
- Open: the slash path still counts `sdk` as the person, so a session started by another Claude session with `/lk approve` as its prompt would approve. That is older than this change and is left for its own fix.
