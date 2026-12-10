# 0018. Only the person approves: a command from the SDK host does not

- Status: accepted
- Date: 2026-12-09

## Context and Problem Statement

The person-only words of `/lk` decide on `origin.kind`. They are `/lk approve` and `/lk reject`; the `/lk gates` words that open or loosen a gate (`ship ok`, `merge ok`, `plan ok`, `allow <path>`, `max <n>`, `off`, `plan required off`, `ship gate off`); and `/lk-reviews more` and a raised `max`. Since 0.1.0 these counted no origin, `composer`, `bridge` and `sdk` as the person. The pipeline words that loosen a gate had no person check at all: `/lk preset <name>`, `approval auto`, `waive`, a raised `small-max`, and `/lk off` and `/lk loop off`.

`sdk` is not the person. Claude Code stamps a prompt the person sends as theirs, and hooks read that stamp as `composer` (or `bridge` through Remote Control). A prompt with no stamp from an SDK host reaches hooks as `sdk`. Examples are the prompt of a session another Claude session started or woke in the desktop app, a `claude -p` run, and an Agent SDK program. So a session started by another Claude session with `/lk approve` as its prompt would approve a gate the person never approved.

The commits that admitted `sdk` give no reason. The likely one is the desktop app. In session transcripts, its typed `/lk` commands are stored with no stamp on Claude Code 2.1.294, and stamped as the person's from 2.1.295 on, which hooks read as `composer`. In the same transcripts, no turn the host started carries the person's stamp. The prompt's `promptSource` is `sdk` for both the person's desktop prompt and a host-written one, so it cannot tell them apart.

[ADR 0017](0017-approval-from-a-project-thread.md)'s thread path already takes only `bridge` and `composer`, and named this gap as open.

## Considered Options

1. Keep `sdk` as the person.
2. Tell the two apart with `promptSource` or another field of the prompt.
3. Drop `sdk` from the person-only words only. Keep it where a prompt only tightens a gate.
4. Drop `sdk` everywhere, the prompt hooks included.

## Decision Outcome

Chosen: option 3. Option 1 leaves the gap. Option 2 has no field to use: hooks get `origin` and nothing else that says who wrote the prompt. Option 4 would loosen the gates. A prompt from the SDK host could then no longer spend the Ship approval or hold the plan gate.

- `isPersonOrigin()` in `plugins/loopkeeper/hooks/lib/names.ts` is the one predicate: no origin, `composer` or `bridge`. The stage's and the gates' `/lk` handlers and the review concern's `/lk-reviews` handler all read it.
- A person-only refusal for an `sdk` command adds one sentence of why (`SDK_NOT_PERSON`), through `notPersonHint()`. Other refusals read as before.
- The stage's `prompt.submit` hook still counts `sdk` with the person. There it only clears a stale turn, spends the Ship approval, and sets the plan hold, all of which tighten. Its thread path (ADR 0017) is unchanged.
- The cards' buttons (`ui.press`) never read a prompt's origin and are unchanged.
- The pipeline words that loosen a gate are the person's too, refused from every other origin, a plugin's included:
  - `/lk preset <name>`: the `default` preset has no gated stage, and the choice is saved for the project. One such command would let Claude reach Ship through `set_stage` and commit.
  - `/lk approval auto`, `/lk waive`, and a raised `/lk small-max`.
  - `/lk reset` while plan approval waits for the person (they rejected the plan, or their prompt asked to approve it): a reset lifts that hold.
  - `/lk off` and `/lk loop off`: these switch the GSD loop off, so the preset goes back to `default` and the gates stop requiring a plan. They are refused in the stage's `/lk` handler, which is first in the chain, so routing and the gates never flip.
  - Reading these words, `approval ask`, a lowered `small-max`, `/lk on` and `/lk loop on` work from anyone.
- Out of scope, open to any origin:
  - `/lk size`: Claude sets it through `set_stage` anyway.
  - `/lk reset` with no hold on: it clears approvals.
  - `/lk auto on|off` and `/lk <stage>`: a move still stops at a gate.
  - `/lk reload`: it re-reads the config files, and editing those is an edit the gates govern.

### Consequences

- Good: another Claude session, a plugin or a program can no longer approve, reject or loosen a gate through `/lk`. Only the person's own command or a card's button does.
- Good: the refusal says why, so a session that tried it can tell the person.
- Bad: the person's own `claude -p "/lk approve"`, or an Agent SDK program they run, can no longer approve. They approve in the terminal, the desktop app, Remote Control or a card.
- Bad: on Claude Code 2.1.294 exactly, the desktop app's typed `/lk` commands are expected to arrive as `sdk`, so every person-only word is refused there. Its transcripts store the commands unstamped, but that engine was not inspected. The card's Approve and Reject buttons still work there. Nothing on the desktop stands in for the other words, since the off buttons only put `/lk off` in the prompt box: use the terminal, or Claude Code 2.1.295 or later, which stamps the command.
- Bad: not verified in the VS Code extension. If it sends typed commands unstamped, they are refused the same way.
- Unchanged: a command with no origin at all still counts as the person, as on an engine that stamps none.
- Limit: hooks cannot see who started a turn. The person's stamp is the only sign, so the check is only as good as the host's stamping.
- Seen live on Claude Code 2.1.325: a `claude -p` run of `/lk approve` and of `/lk preset default` arrives as `sdk` and is refused, with why.
- Open: the other tests set the origin themselves. Two things are still to do: a live check in the desktop app (a typed `/lk approve` opens the gate; the off button's `/lk off`, sent with Enter, arrives as `composer` and switches the loop off; a session started with `/lk approve` as its prompt is refused), and a run on the pinned 2.1.294.
