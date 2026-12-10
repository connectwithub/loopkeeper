# loopkeeper

loopkeeper is a Claude Code plugin, the core of the [loopkeeper set](../../README.md), that runs a task loop (plan, validate the plan, execute, verify, QA, ship) and enforces its rules. It adds approval gates, a file budget per turn tied to the approved plan, protected paths, a ship gate, merge and amend guards, model routing by role, bounded review loops and a decision log. The rules are hooks with shared state, not instructions the model may ignore: a call the rules refuse does not run. You agree on a plan once; with the gates on, Claude cannot edit before that plan is approved, change more files than it allows, or commit and push before you say so, and after `/lk approve` it carries on by itself.

**Use it when**

- A large change should follow a plan you approved, with Claude held at the gate instead of asked to wait.
- Parts of the repo are off limits or need your OK first, such as `docs/decisions/`, migrations or `.env` files.
- You want commits, pushes and merges held until you approve them, and merges to the default branch held until CI is green.

**Install:** `/plugin install loopkeeper@loopkeeper`, after `/plugin marketplace add connectwithub/loopkeeper` (the add-ons are listed in the [set's README](../../README.md)).

**Data handling:** it keeps its saved settings (such as the preset, the approval mode and the routes) in its own plugin store, and the loop's state in session state. It reads `~/.claude/loopkeeper.json` and `<project>/.claude/loopkeeper.json`, and writes only the review log, `.claude/loopkeeper-review.jsonl`, and the project's decision log. It runs read-only `git` and `gh` queries for the merge gate and the Files pane; the `gh` ones reach GitHub through your own `gh` sign-in. It has no network of its own and makes no model calls, except the decision watch, which is off by default and, when on, makes model calls on your own Claude Code session. It collects no personal data; what it saves stays until you delete it. Details under [Footprint](#footprint).

**Commands:** `/lk` (also `/loopkeeper`), `/lk-files`, `/lk-reviews`, `/lk-decide` and `/lk-decisions` are listed under [Commands](#commands), and the five tools it gives the model under [Tools](#tools).

Requires Claude Code 2.1.294 or later.

## Try it

```sh
claude --plugin-dir /path/to/loopkeeper/plugins/loopkeeper
```

Then run `/lk` for the hub, or `/lk status`. To install it from the loopkeeper marketplace (https://github.com/connectwithub/loopkeeper), see [Install](../../README.md#install) in the set's README.

loopkeeper uses its own command names. The built-ins own `/loop` and `/code-review`, so the old names are gone (see [ADR 0002](../../docs/adr/0002-command-names.md)).

| Before | After | Notes |
| --- | --- | --- |
| `/pipeline` | `/lk stage` | Opens the Stage pane. `/lk` alone opens the loopkeeper hub, which links every pane. `/loopkeeper` is the long form. |
| `/pipeline <stage>`, `next`, `back` | `/lk <stage>`, `/lk next`, `/lk back` | Sub-command words win over stage ids. |
| `/pipeline approve`, `waive`, `status` | `/lk approve`, `/lk waive`, `/lk status` | |
| `/pipeline preset <name>`, `size`, `small-max`, `auto` | `/lk preset <name>`, `/lk size`, `/lk small-max`, `/lk auto` | |
| `/pipeline reset` | `/lk reset` | Resets the stage machine. |
| `/pipeline approval auto\|ask`, `/gsd approval auto\|ask` | `/lk approval auto\|ask` | One mode for the whole plugin ([ADR 0005](../../docs/adr/0005-one-approval-mode-and-plan-list.md)). |
| `/gsd` | `/lk routes` | Opens the routing pane. |
| `/gsd on\|off`, `/gsd loop on\|off` | `/lk on\|off`, `/lk loop on\|off` | GSD mode and the loop. |
| `/gsd route <role> <model>`, `/gsd explain <text>` | `/lk route <role> <model>`, `/lk explain <text>` | |
| `/gsd reset` | `/lk route reset` | `/lk reset` is the stage reset. |
| `/gsd text` | `/lk text` | Plain-text status. |
| `/change-control` | `/lk gates` | Opens the gates pane. |
| `/change-control text`, `files` | `/lk gates text`, `/lk gates files` | `/lk-files` still opens the Files pane. |
| `/change-control on\|off` | `/lk gates on\|off` | Session switch for every gate. Not the same as `/lk on\|off`. |
| `/change-control max <n>` | `/lk gates max <n>` | |
| `/change-control plan ok`, `plan required on\|off`, `plan paths` | `/lk gates plan ok`, `/lk gates plan required on\|off`, `/lk gates plan paths` | |
| `/change-control ship ok`, `ship gate on\|off` | `/lk gates ship ok`, `/lk gates ship gate on\|off` | |
| `/change-control band on\|off` | `/lk band [stage\|gates\|files\|routing\|review\|decisions] on\|off` | No concern named means all of them. |
| `/review`, `/reviews` | `/lk-reviews` | Same words: `text`, `status`, `clear`, `kinds`, `kind`, `target`, `max`, `more`, `ship`, `reopen`, `stop`, `band`, `context`. |
| `/decide`, `/decisions`, `/files` | `/lk-decide`, `/lk-decisions`, `/lk-files` | The same words behind the `lk-` prefix. |
| tools `set_stage`, `review_cycle`, `review_item`, `review_status`, `record_decision` | `mcp__loopkeeper__<name>` | Same names and inputs. |

## Commands

Everything is under `/lk` (or `/loopkeeper`), except `/lk-reviews`, `/lk-decide`, `/lk-decisions` and `/lk-files`. Each word is answered by the concern that owns it; shared words (`status`, `text`, `reload`, `band`, `on`, `off`) are answered by every concern and joined in one reply.

### `/lk`

| Form | What it does |
| --- | --- |
| `/lk` | Opens the loopkeeper hub: the stage, one row per panel with its live status, the other mods and the actions. |
| `/lk stage` | Opens the Stage pane. |
| `/lk help` | Lists the keys (below). |
| `/lk status`, `/lk text` | Status: stage, routing and gates. `text` is plain text. `/lk status` also says `Continue after approval: on` or `off`. |
| `/lk <stage>`, `/lk next`, `/lk back` | Moves the stage. `<stage>` is an id of the current stages. `stage` and `help` are read as the words above, so a custom stage with one of those ids is reached with `next`, `back` or `set_stage`. |
| `/lk approve` | Answers a waiting gate request first, with its first Allow (see [The gates](#the-gates)): the one raised in the latest main turn, or, when the stage has nothing of its own waiting, the newest one. The reply names the answer and says what else still waits, and the model carries on. With no request pending, it approves the current stage's gate or, from the stage before a gate, the next one, then asks the model to carry on (see Continue after approval). From the stage before (no gate of its own waiting, no budget waiting) it opens the next stage's gate and moves into it: at Plan in the gsd preset the Validate plan gate ("Approved the Validate plan gate and moved to Validate plan; Claude may start Execute."), at QA the Ship gate. The approval also vouches for the verifier of the stage it leaves and of the gate's stage. It never opens a gate two stages ahead; a gate already approved (after `/lk back`) is moved into without approving it again. At Validate plan, or opening it from Plan, it approves the planned file budget with the plan. At any other gate a planned budget that still waits comes first: this `/lk approve` approves the budget, the next one the gate. With the gate already open, or no gate, it approves a waiting budget. |
| `/lk reject [note]` | Rejects the gate or verifier that the gate card shows (see Gate cards in [The loop](#the-loop)). Nothing moves: the gate stays closed, or the verifier stays required. The Stage pane's history notes it as `rejected`, the card hides, and the model gets one prompt not to move past it, with the note when one is given. At Validate plan it also holds the plan, so a later consistent verdict no longer opens the gate; only `/lk approve` does. `/lk status` then reads `Plan approval: held after your rejection`. With no card showing it answers "Nothing at <stage> waits for your answer." Only the person can run it. |
| `/lk waive` | Marks the current stage's verifier (⇄) as satisfied by the user. The gate card's **Approve without a verifier** does the same, and the model carries on. `/lk approve` at a verifier stage with nothing else waiting does the same. Only the person's own counts. |
| `/lk size small\|large` | Sizes the task. |
| `/lk small-max <n>` | The small-task limit for this session, 1 to 20. Only the person raises it; lowering it works from anyone. |
| `/lk preset <name>` | Sets the stage preset for the project. Only the person's own counts: `default` has no gated stage. |
| `/lk approval auto\|ask` | Plan approval mode for the project. Only the person sets `auto`; `ask` works from anyone. |
| `/lk auto on\|off` | Automatic stage moves. |
| `/lk reset` | Clears size, verdict, hold, waiver, files and the approved budget. |
| `/lk on\|off` | GSD mode. Only the person turns it off. |
| `/lk loop on\|off` | The loop: the `gsd` preset and the plan gate with it. Only the person turns it off. |
| `/lk reload` | Re-reads `loopkeeper.json` for every concern. |
| `/lk band [stage\|gates\|files\|routing\|review\|decisions] on\|off` | Shows or hides a band. With no concern named, all of them. |
| `/lk routes` | Opens the routing pane. |
| `/lk route <recon\|execute\|verify\|hard\|default> <haiku\|sonnet\|opus\|model-id>` | Overrides a role's model. Saved in the plugin store for every session on this machine until `/lk route reset`. |
| `/lk route reset` | Drops every `/lk route` override. |
| `/lk explain <text>` | Says which role and model a subagent with this description would get. |
| `/lk gates …` | The gates, below. |

### Keys

`/lk` is the way in. Claude Code 2.1.294 lets a plugin bind keys only inside its own panes and band, so there is no global shortcut. The keys work while a loopkeeper pane has the focus; a pane opened from the hub or the nav row takes the focus when it can ([ADR 0014](../../docs/adr/0014-hub-and-keys.md)).

| Where | Key | What it does |
| --- | --- | --- |
| Stage, Gates, Files, Routes, Reviews and Decisions panes | `0` to `6` | The nav row on the first line: `0` Hub, `1` Stage, `2` Gates, `3` Files, `4` Routes, `5` Reviews, `6` Decisions. Closes this pane and opens that one. |
| Hub | `1` to `6` | Opens that panel, as above. |
| Hub | `m`, `u`, `h`, `t`, `w`, `p`, `s` | The add-ons: Agents (`/lk-agents cards`, lk-agent-map), Budget (`/lk-budget`, lk-token-budget), Handoff (`/lk-handoff show`, lk-handoff-guard), Attention (`/lk-attention`, lk-attention), Where (`/lk-where`, lk-where-am-i), PRs (`/lk-prs`, lk-pr-watch), Secrets (`/lk-secrets`, lk-secret-guard). Each shows only when that add-on's command is listed. On the desktop a press closes the hub and runs the command, which opens the mod's own pane. On the terminal, or if the run is refused, it fills an empty prompt box with the command and says "Press Enter"; with a draft it keeps the draft and names the command to type. |
| Hub | `a` | Approves what waits, the way `/lk approve` does (a planned budget before a gate other than Validate plan); shown only while something waits, or, while a task is in play, when `/lk approve` can open the next stage's gate. Then the model carries on. |
| Hub | `o` | Puts `/lk on` or `/lk off` in the prompt box. |
| Hub | `c` | Closes the hub. |
| Prompt box | ctrl+x tab | Focuses the band, or a pane that opened without the focus. On the terminal a toast says so, once per session; the desktop shows no such toast. |

A pane's own buttons keep their letter keys where they have one (`b: Back`, `n: Next` and so on); no digit is used by them. The Files pane's name filter takes every key while it has the focus, so digits switch panes there only once the focus leaves it.

Status chips in the panes (`Not committed`, `Reading`, `ask`, `deny`, `asked`, `p0` to `p2` and the like) are rounded Svg pills on the desktop app, VS Code and mobile: white text on a fill dark enough for a contrast ratio of 4.5:1 or more (the kit's `CHIP_HEX`). The terminal draws a chip as `● text` in the tone's colour ([ADR 0013](../../docs/adr/0013-kit-v3-svg-and-theme-fills.md)).

### `/lk gates`

From the gates' own usage line: `pane`, `text`, `files`, `max <n>`, `plan ok`, `plan required on|off`, `plan paths`, `ship ok`, `ship gate on|off`, `merge ok`, `allow <path>`, `on`, `off`, `reload`, `band on|off`.

- `/lk gates on|off` is the session switch for every gate. `/lk on|off` is GSD mode. The two are different.
- `/lk gates max <n>` sets a per-turn limit for the session. `/lk gates reload` is the same as `/lk reload`. A raise from a request card replaces the override when it is higher.
- `/lk gates plan ok` allows edits for the session. While the pipeline's plan gate (gsd: Validate plan) is still pending, the reply says that gate is separate: moving past it still needs `/lk approve` (in auto approval a plan validator's consistent verdict also opens it). When the user runs it, Claude carries on.
- `/lk gates ship ok` opens shipping for the session and, like the Ship approval, lets the next push or merge to the default branch through. `/lk gates merge ok` lets only that next one through (once). When the user runs either, Claude carries on.
- `/lk gates allow <path>` allows a protected path whose rule is `ask` for the rest of the session, as **Allow for session** does in the terminal; the path is relative to the project root, or absolute. `allow` alone lists the paths allowed so far. A `deny` rule cannot be allowed this way. When the user runs it, Claude carries on.
- `plan ok`, `max <n>`, `ship ok`, `merge ok` and `allow <path>`, and the words that loosen a gate (`off`, `ship gate off`, `plan required off`), count only when the user runs them; from another plugin, or from the SDK host (another Claude session's prompt, a `-p` run), they are refused ("Only the user can …"; for the SDK host with why, [ADR 0018](../../docs/adr/0018-only-the-person-approves.md)). The words that tighten one (`on`, `ship gate on`, `plan required on`) work from anyone.
- The config is read from the project root, and the plan and protected-path checks resolve paths against it, so a shell `cd` does not move them.

### `/lk-reviews`

```
/lk-reviews [text | status [subject] | clear <subject> | kinds | kind <subject> <kind> | target <n> [subject] |
          max <n> [subject] | more <subject> [n] | ship <subject> | reopen <subject> | stop <subject> |
          band on|off | context on|off]
```

With no words it opens the review pane. `kind` is one of `critic`, `review`, `plan`, `qa`, `copy`, `design`.

**Review loops.** A loop has a limit of passes (`max`; the kind's preset when none is set). When every pass is used and the loop is not done, it waits for the person. The band above the prompt then shows a card, `<name> · <used>/<max> rounds used, not done (<why>)` (cycles for score kinds), with **Allow <n> more** and **Stop here**. The Review pane shows **Allow <n> more** beside Reopen and Close. **Allow <n> more** adds the kind's default (plan 2, review 3, qa 3, copy 3, critic 4, design 4). `/lk-reviews more <subject> [n]` adds `n` instead. A limit cannot go past 20. **Stop here** and Close end the loop. After a grant or a stop, Claude gets one carry-on prompt: it runs the next pass, or it reports the open items and carries on with the task.

Only the person raises a limit. `more`, and `max` when it raises a loop's limit, are refused when a model or the SDK host runs them ("Only the user can …"). Lowering `max` works from anyone. Claude cannot record a pass past the limit: the record is refused with "Not recorded: … has used its … passes", and Claude asks the user how to proceed.

### `/lk-decide`, `/lk-decisions`, `/lk-files`

- `/lk-decide <decision> -- <why> #tag #tag` records a decision. `/lk-decide prefs [clear]` lists or clears the learned preferences. `/lk-decide watch on|off|status` and `/lk-decide watch model <haiku|sonnet|model id>` control the decision watch (off by default).
- `/lk-decisions` opens the decision pane. `/lk-decisions text`, `/lk-decisions reload`, and `/lk-decisions band on|off` do the rest. Its pending major decisions have **Record** and **Skip** on each row, acting on that row, and **Record all** when there are two or more. When the hourly cap (`watchMaxPerHour`) pauses the watch, a card above the prompt says `Decision watch paused: <n> calls in the last hour` with **Allow <n> more** (the next calls run) and **Keep paused** (the card hides until the window frees up). The pane keeps the same line, with the buttons.
- `/lk-files` opens the Files pane: what Claude read and edited this session, and the project tree. It still opens when loopkeeper is off.

## Tools

Claude calls these tools; they are named `mcp__loopkeeper__<name>`.

| Tool | Inputs | What it does |
| --- | --- | --- |
| `set_stage` | `stage` (required), `note`, `size` (`small` or `large`), `files` (a number, for the plan's budget), `verdict` (`consistent` or `issues`) | Moves the stage, sizes the task, records the file count or a plan verdict. |
| `review_cycle` | `subject` (required), `kind`, `doneBy` (`score` or `items`), `score`, `target`, `maxCycles`, `cycle`, `verdict` (`ship`, `iterate` or `stop`), `items` (`text`, `priority` `p0`/`p1`/`p2`, `done`) | Records one pass of a review loop. It is wrapped by the stage, which records a plan pass as the plan verdict when the review is done. |
| `review_item` | `subject`, `text` (required), `done`, `proof`, `priority` | Adds an open item, or closes one with a proof (a path, output or commit). |
| `review_status` | `subject` (optional) | Shows one subject's loop state, or all of them. |
| `record_decision` | `decision` (required), `why`, `tags` | Appends a decision to the project's log. |

## The loop

The loop is a list of stages. Each stage is a move in `set_stage` or `/lk <stage>`. The GSD preset is the full loop; the default preset is four plain stages.

| Stage id | Label | Gate | What it needs |
| --- | --- | --- | --- |
| `plan` | Plan | | Claude writes Goal, Steps, Done-when and the files it touches. Given as `set_stage {stage:'plan', size:'large', files:n}`. |
| `validate-plan` | Validate plan | ⚑ gate, ⇄ verifier | A subagent whose type or description matches `valid\|review\|verif\|critic\|audit\|plan` must finish. Then `set_stage {stage:'validate-plan', verdict:'consistent'\|'issues'}`. Consistent opens the gate in auto approval; in ask approval the user approves it. |
| `execute` | Execute | | The work, through subagents. Routing picks their models. |
| `validate` | Validate | ⇄ verifier | A subagent matching `verif\|valid\|review\|critic\|audit\|test\|qa` must finish during this visit. |
| `qa` | QA | | Tests and the build run. |
| `ship` | Ship | ⚑ gate | Shipping commands are held until the stage opens shipping (`/lk approve`). |

⚑ means the stage is a gate and waits for approval. ⇄ means a verifier subagent is required before the stage can move on. A verifier counts once per visit to the stage, except that a small task's waiver counts the first time.

- **Presets.** `default` is `plan, build, qa, ship`, with no gates and no verifier. `gsd` is the full loop above. `/lk preset <name>` sets one for the project; a project can define its own presets in the `pipeline` section.
- **GSD mode.** `/lk on` and `/lk off` switch GSD mode. `/lk loop on` runs the loop: with GSD mode and the loop both on, the stage uses the `gsd` preset and the gates require a plan. A change of mode moves the preset only while the loop is on, and `/lk loop off` goes back to the default preset. A session that starts with both on begins in `gsd`.
- **Sizing.** Every task is sized first, with `set_stage {stage:'plan', size:'small'|'large'}` or `/lk size small|large`. A small task is one clear change in at most `pipeline.smallMaxFiles` files (default 3). It waives the plan gate and the verifier. If a fourth file is about to be touched, the growth guard refuses it, the task goes back to Plan, and its size is cleared. A large task runs the full loop.
- **Approval.** `/lk approval auto` (the default) lets a validator's consistent verdict open the plan gate. `/lk approval ask` keeps the gate closed until the user approves it: `/lk approve`, the gate card's `Approve plan · n files` button, the Stage pane's `Approve gate` button or the hub's `a`. `/lk approve` works from Plan too: it opens the Validate plan gate and moves there (see `/lk approve` in Commands). The mode is kept per project.
- **Gate cards.** When a stage gate or a verifier holds the pipeline, a card above the prompt (terminal and desktop app, also with the stage band off) says which gate is held and why. It has **Approve** and **Reject**, and its last line names the command to type instead: `or type /lk approve · /lk reject`. It shows for:
  - the Validate plan gate while it waits for the user (ask approval, or a hold), or after Claude's move past it was refused (in auto approval it otherwise waits for the validator, and shows no card), or when a consistent verdict was recorded before any validator subagent completed. Its Approve is `Approve plan · n files`;
  - the Ship gate while it holds shipping: not with the ship gate off or `/lk gates ship ok` on, and not while a ship request's own card asks. Once the user answers a ship request's card (Allow once, Open shipping for this session or Deny), the Ship card does not come back for the rest of the task; later held ship commands ask through their own request card. It shows again if Claude's answer asks for `/lk approve`;
  - any other gate stage (custom presets can gate any stage) while it is not approved;
  - a verifier stage (⇄) after Claude tried to move on before a verifier finished. Its Approve is **Approve without a verifier**, and its last line says `or type /lk approve · /lk reject`;
  - the next stage's gate, after a move jumped past it;
  - a planned file budget that waits for the user (over `autoBudgetMax`, or after the plan moved on without it), with the stage band on or off. It replaces the band's lone `Approve budget · n files` button. Its Approve approves the budget it names and its Reject keeps the base limit. It waits while a gates request card is showing;
  - whatever `/lk approve` would answer, when Claude's answer asks the user to run `/lk approve` or `/lk waive`: the current stage's gate, the file budget, the gate ahead or a verifier. That card clears on a stage move, a new task or any answer.

  **Approve** does what `/lk approve` does for that gate, without answering a gates request first (`/lk waive` for a verifier; `/lk approve` at a verifier stage with nothing else waiting waives it too, and the verifier card's last line says `or type /lk approve · /lk reject`): the plan gate approves the planned file budget with it, the Ship gate gives the merge credit, and the gate ahead is opened and moved into. **Reject** does what `/lk reject` does (see Commands): nothing moves and the gate stays closed. Claude gets one prompt not to move past it, for example "The user rejected the Review gate. Do not move past it; ask the user what to change." For a verifier the prompt asks for a verifier subagent instead. The card clears once it is answered, and on a move. A rejected card comes back when Claude tries the move again or records a new verdict. A press sends the carry-on prompt under the same rules as Continue after approval below.
- **Backward moves.** When Claude moves the stage back with `set_stage`, the approvals of the gates after the target are dropped, with the Ship approval and the merge credit. Leaving QA or Ship backwards also says that new work starts at Plan (`set_stage {stage:'plan', size, files, note}`), and says when the Ship approval was dropped. `/lk back` keeps every approval. Automatic moves never go backwards.
- **Continue after approval.** When a user approval changes something (a gate or a waiting budget newly approved, or a move into the next stage's gate from the stage before it), a gate request the user answers (its card, the Gates pane or `/lk approve`), a gate card the user answers (Approve or Reject, or `/lk reject`), or a `/lk gates allow`, `ship ok`, `merge ok`, `plan ok` or `max` command the user runs that changes something, or a review loop's **Allow <n> more** or **Stop here** (its card, its pane button or `/lk-reviews more`), loopkeeper submits one prompt so the model carries on: "The user ran /lk approve. <outcome> Carry on with the task from where you stopped." For a request the outcome names what was allowed or denied, and the refused path, glob or command label, never the raw Bash command: "The user allowed all of docs/decisions/** for this session. Run the refused call again. Carry on with the task from where you stopped." A denial ends with "Do not retry it; ask the user how to proceed." instead. For a review loop the outcome names the passes allowed and the new limit, or says the loop was stopped and asks Claude to report the open items. The prompt is framed as the plugin's message, not as the user's. From `/lk approve` it is sent just after the command answers. During a running turn it waits for that turn's end and is dropped if the stage has moved on by then; a budget-only approval during a turn sends nothing. It is never sent in a non-interactive session, with the kill switch on, or with `pipeline.continueOnApprove: false`. Non-interactive here means no person at the prompt and no app surface attached, as in a plain `-p` run; a desktop session counts as interactive even when the desktop app hosts Claude Code through the SDK. Model-side approvals (a validator's verdict, a plan review pass, `ExitPlanMode`) send nothing. At Ship, the user's `/lk approve` is the asking, so the model goes on into the commit or push ([ADR 0012](../../docs/adr/0012-continue-after-approval.md)).
- **Next step after every answer.** After each answered main turn, a notice line in the chat (dim; Claude does not read it) says where the task stands and what moves it on: `loopkeeper · <Stage> (<n> of <m>) · <next step>`, for example `loopkeeper · QA (5 of 6) · Next: Ship. Claude moves on when it starts that work, or /lk approve opens Ship now.` The next step is decided on the current stage, and the first case that applies wins:
  1. The band shows an Approve button (the plan gate waits for the user in ask approval or under a hold, or a planned file budget waits): "Waiting for you: /lk approve (or a in /lk)."
  2. Validate plan's gate is not approved, approval is auto and nothing holds it: "A plan validator's consistent verdict opens the gate, or /lk approve."
  3. Any other stage's gate is not approved (custom presets can gate any stage), except Ship and the last stage: "Waiting for you: /lk approve."
  4. A verifier subagent must finish before the move: "A verifier subagent checks the work first."
  5. Ship, with the ship gate on and shipping not open (no `/lk approve` at Ship, no `/lk gates ship ok`): "/lk approve when you want Claude to commit, push or open a PR."
  6. The last stage, whatever its id: "Last stage: ask Claude to commit, push or open a PR; /lk reset starts the next task."
  7. Otherwise: "Next: <next stage>. Claude moves on when it starts that work, or /lk next." When the next stage has a gate not yet approved, the sentence ends "or /lk approve opens <next stage> now." instead, except for a Ship gate with the ship gate off or `/lk gates ship ok` on.

  A small task in a preset with a plan gate adds "Small task: the Validate plan gate is waived." The line shows only in an interactive session (see Continue after approval), with the kill switch off and `pipeline.nextHint` on, and only while a task is in play (sized, or the stage past the first). It does not show after a subagent's turn, a refusal, an interrupted turn or an API error. It is logged with `$.ui.log`, once per answered main turn and before any continue prompt: the terminal and the desktop draw it as a dim notice, the answer's text is left as it is, and the line is not sent to the model. The same sentence sits under the title of the hub and the Stage pane, and on the `Next:` line of `/lk status`.
- **Hold phrase.** A prompt the person sends (typed, through the bridge, or from the SDK host) that asks to wait holds the gate even when the verdict is consistent: phrases such as "wait for approval", "ask me first", "check with me", "let me approve the plan", "I want to review the plan", "review the plan first", "plan only" or "just the plan". A mention such as "once I approve the plan" does not hold. A prompt from anywhere else (a plugin, a peer session, a task notification, a channel) never holds. Rejecting the Validate plan gate (`/lk reject`, or the gate card's Reject) sets the same hold. `/lk approve` clears the hold.
- **Plan material.** Files in the scratchpad (`/tmp/claude-*`), `.claude/plans/**`, `docs/plans/**`, `**/*.plan.md` and `**/*.plan.html` are plan material. They are exempt from the plan gate and never count toward the file budget. The list is `changeControl.planPaths`. Paths resolve against the project root (where the session started, or where `/cd` or a worktree move took it), so a shell `cd` into a subfolder does not change what counts. Protected rules still apply to a plan file if its path matches one; the defaults match none.

## The file budget

Claude Code's turn is the unit. loopkeeper counts the distinct files a turn edits (Edit, Write, MultiEdit, NotebookEdit and Bash writes it can see), and refuses the edit that would pass the limit unless someone allows it.

- **Base.** `changeControl.maxFilesPerTurn` is 10 ([ADR 0011](../../docs/adr/0011-plan-scoped-file-budget.md)).
- **Plan budget.** `set_stage {stage:'plan', size:'large', files:n}` records the planned count. Approving the plan approves `n + planSlack` files (`planSlack` is 10). The text "13" is read as 13; "12 files", 2.5, 0 and negatives are refused. Approval comes from a validator's consistent verdict in auto approval, a plan review pass with no open p0 or p1 item, leaving Plan in a preset with no plan gate (below), `/lk approve`, the band's `Approve plan · n files` button, the Stage pane's `Approve gate` button, or the hub's `a`.
- **No plan gate.** In a preset whose plan stage has no gate (the default preset), leaving Plan forward through `set_stage` or an automatic move, in auto approval with no hold, approves a waiting budget the way a validator's verdict would, up to `autoBudgetMax`. A move through `ExitPlanMode` does not (see Plan mode).
- **Auto approval limit.** Auto approval covers budgets up to `autoBudgetMax` (40) planned files. A larger budget leaves the plan gate open and waits for the budget card's Approve (`Approve budget · n files` on the band) or `/lk approve`. This also works later, from Execute.
- **Plan mode.** Approving a plan through Claude Code's plan mode (`ExitPlanMode`) moves the stage on and satisfies the gates' plan check. It does not approve the planned file budget. The budget then waits for the budget card's Approve or `/lk approve`, and until then the base limit applies.
- **Limit in force.** The limit is the `/lk gates max <n>` override if one is set. Otherwise it is the largest of the base, the approved budget and the session raise.
- **The limit question.** Past the limit, the user is asked with four options: `Allow 1 more`, `Allow rest of turn`, `Raise to <limit + planSlack> for this session`, and `Stop`. With no plan, the raise reads `Raise to 20`. The figure is computed once, so the label and the effect match. `Stop`, a dismissal, or no one to ask (a non-interactive session) denies the edit and ends the turn 250 ms later. The question is put only in the terminal; on the desktop app, mobile or VS Code the edit is denied the same way and a request is raised (see The gates), whose raise holds for the session. A raise above a `/lk gates max` override wins over it.
- **Lifetimes.** `turn.start` resets the turn's count. A subagent's turn does not reset it, and a subagent's edits count only when `changeControl.countSubagents` is on. The approved budget clears when the plan is approved again, when the stage goes back to Plan, when the task is re-sized, on `/lk reset`, and for a small task. Re-planning before approval replaces the count. A session raise lasts the session. When several values apply, the larger one wins.
- **Band.** The band reads `gates  ● <count>/<limit> files  ● plan ok  ● merge gate  ● ship held`, with where the limit comes from on the right (`budget 23`, `raised 33`, `max 3`). The gates pane reads, for example, `Files per turn: 23 (the approved plan's budget: 13 planned + 10)`.

## The gates

Each gate decides one kind of call. The `/lk gates` commands and the config keys in [Config](#config) change them. `CLAUDE_MODS_DISABLE` turns them all off (see [Kill switch](#kill-switch-and-failing-closed)).

When a gate needs the user's yes and cannot put a question to them, it raises a request as well as refusing. The request shows where the user can answer it: a card above the prompt on the desktop app (drawn even with the gates band off), the Gates pane on VS Code and mobile (`/lk gates`), and, with `-p`, the refusal names the command to run. The terminal keeps its own dialogs. Each request offers the buttons listed under its gate below. A press is the user's answer: it is logged, and Claude carries on with the task after it, in one prompt per turn ([Continue after approval](#the-loop)). A move to another stage clears the pending requests, and a request expires after three main turns without an answer. `/lk approve` answers the newest one (see Commands). A grant or a raise made this way lasts for the session.

### Plan gate

| | |
| --- | --- |
| Trigger | Edits to work files before a plan is approved |
| What happens | Refused with a message. With a plan gate it asks for `/lk approve`, which opens the gate from that stage or the stage before it (gsd: Plan or Validate plan), or `/lk gates plan ok`; without one, it says to move the pipeline past Plan or ask for `/lk gates plan ok`. Stage names come from the preset's labels. |
| Setting (default) | `requirePlan` (off; the GSD loop turns it on) |
| How to get past it | `/lk approve` (at Validate plan or the stage before it), `/lk gates plan ok`, `/lk gates plan required off` |

### Files per turn

| | |
| --- | --- |
| Trigger | An edit that passes the limit (see [the file budget](#the-file-budget)) |
| What happens | In the terminal, asks with four options; without a yes, denies and ends the turn. Elsewhere it denies, ends the turn and raises a request: the card above the prompt (desktop app), or the Gates pane (VS Code, mobile). With `-p`, the refusal names `/lk gates max <n>`. The request offers **Raise to <n> files a turn for this session** and **Deny**. The raise lasts the session, not the turn, since a turn starts its count again |
| Setting (default) | `maxFilesPerTurn` (10), `planSlack` (10), `autoBudgetMax` (40), `countSubagents` (off) |
| How to get past it | The options; the request's raise; `/lk gates max <n>` |

### Protected paths

| | |
| --- | --- |
| Trigger | An edit to a path matching a glob (relative to the project root, as for plan material) |
| What happens | In the terminal, asks `Allow once`, `Allow for session` or `Deny`. Elsewhere it refuses and raises a request: the card above the prompt (desktop app), or the Gates pane (VS Code, mobile); with `-p` the refusal names `/lk gates allow <path>`. The request offers **Allow this file** (for the session, as `/lk gates allow <path>` does), **Allow all of `<glob>` for this session**, and **Deny**. A `deny` rule refuses outright and raises no request, so it offers no Allow |
| Setting (default) | `protected`: `docs/decisions/**` ask, `.env*` deny, `**/migrations/**` ask |
| How to get past it | The answer, a request's Allow, or `/lk gates allow <path>`; `{"glob", "action":"off"}` removes a rule |

### Ship gate

| | |
| --- | --- |
| Trigger | `git commit`, `git push`, `gh pr create`, `gh pr merge`, `gh release create`, `npm`, `pnpm`, `yarn` (and `yarn npm`) `publish`, `cargo publish`, `pip upload`, `twine upload` |
| What happens | Refused until the stage has opened shipping, on every surface, and raises a request: the card above the prompt (desktop app and terminal), the Gates pane (VS Code, mobile), or, with `-p`, the command. The request offers **Allow this `<what>` once**, which lets one call of the named commands through (not a different ship command; an approved `git push origin main` also passes the merge gate, so one press covers both), **Open shipping for this session** (as `/lk gates ship ok` does), and **Deny** |
| Setting (default) | `shipGate` (on) |
| How to get past it | `/lk approve` at Ship or the stage before it (a waiting file budget comes first), the request's buttons, `/lk gates ship ok`, `/lk gates ship gate off` |

**How long the Ship approval lasts.** The Ship approval (`/lk approve` at Ship, or into it) covers the next commit or push. It is spent by the first message the person sends after a shipping call passed on it: the approval and the merge credit go, the stage prints "Ship approval used: the next commit or push needs a fresh OK.", and the next commit or push is held. A message that starts with `/`, a plugin's prompt and an auto-continuation do not spend it, and neither does a message the person sends before anything has shipped under it. `/lk approve` at Ship re-approves. After a held push, its first run allows that push once and its second run approves the gate. `/lk gates ship ok` and **Allow pushes for this session** are not spent. The flag is saved with the task and restored on resume.

**From a Claude Projects thread.** A Projects thread passes each message to its session as a prompt, and slash commands do not run there, so `/lk approve` typed in the thread never reaches the command. loopkeeper reads the thread's message instead. When the session owner's message is exactly `/lk approve` or `/lk gates ship ok` (or the same with `/loopkeeper`; spaces, tabs and line breaks around and between the words are ignored, nothing else is), it runs that command's own code before the turn and tells Claude the outcome as context. A message from anyone else in the thread, a message that only contains the command, and the same text in a plugin's prompt, another session's message or a tool's output approve nothing; a refused one is reported to Claude with the reason. Each thread message applies once, also after a resume, and an approval from the thread does not spend the Ship approval. [ADR 0017](../../docs/adr/0017-approval-from-a-project-thread.md) has the details and the limits.

### Merge gate

| | |
| --- | --- |
| Trigger | `gh pr merge`; `git merge <ref>` while the default branch is checked out (with the current branch unknown, when the arguments name the default branch); `git push` that updates the default branch |
| What happens | With `requireGreenCi`, a PR merge is held while its checks fail or run (`gh pr checks`), and a session allow does not pass that. Then the user's yes: the Ship approval (`/lk approve` at Ship or into it, the Stage pane's `Approve gate` or the hub's `a`), `/lk gates ship ok` or `/lk gates merge ok`, which lets the next one through, once. Off the terminal the refusal raises a request, shown as the card above the prompt (desktop app) or in the Gates pane (VS Code, mobile); with `-p` it names `/lk gates merge ok`. The request offers **Allow this push** (or **Allow this merge**), once; **Allow pushes for this session** (or **Allow merges for this session**), for later pushes and merges to the default branch; and **Deny**. In the terminal, `Merge now?` with `Merge` or `Cancel` stays. A move to any stage other than Ship (this includes a `/lk gates merge ok` given at another stage), or `/lk reset`, takes back an unused yes. A call that another rule refuses does not spend it |
| Setting (default) | `mergeGate` (on), `requireGreenCi` (on) |
| How to get past it | The request's Allow, the Ship approval, `/lk gates ship ok` or `/lk gates merge ok`; in the terminal, `Merge`; `mergeGate: false` |

### Amend

| | |
| --- | --- |
| Trigger | `git commit --amend` on the default branch or on a pushed HEAD |
| What happens | Refused: make a new commit |
| Setting (default) | `blockAmend` (on) |
| How to get past it | `blockAmend: false` |

### Add-all

| | |
| --- | --- |
| Trigger | `git add -A`, `--all`, `.` and similar, when files outside the session are untouched |
| What happens | Refused: stage the files by name |
| Setting (default) | `blockAddAll` (off) |
| How to get past it | `blockAddAll: true` turns it on |

### Growth guard

| | |
| --- | --- |
| Trigger | A small task's fourth file |
| What happens | Refused before the other gates see it; the task returns to Plan and its size clears |
| Setting (default) | `pipeline.smallMaxFiles` (3); `/lk small-max <n>` (1 to 20) |
| How to get past it | `/lk size large` |

### Spawn routing

| | |
| --- | --- |
| Trigger | A subagent starts while GSD mode and routing are on |
| What happens | Its model is set by role. A routing error lets the spawn through unchanged |
| Setting (default) | `routing` (see [Config](#config)) |
| How to get past it | `/lk route <role> <model>`, `/lk route reset`, `/lk loop off` |

Notes:

- Protected rules are checked on every edit, including plan files.
- A gate that fails on an error refuses the call and says so. See [Kill switch and failing closed](#kill-switch-and-failing-closed).
- The ship gate and the merge gate read the commands in the Bash call. A command assembled in a script is not seen.

## Config

Settings come from two JSON files, read in this order. Later layers win:

1. Built-in defaults.
2. `~/.claude/loopkeeper.json` (the user file).
3. `<project>/.claude/loopkeeper.json` (the project file).

Session overrides kept in the plugin store (set by `/lk`, for example `/lk preset`, `/lk gates max`, `/lk route`) apply after the files. A broken file is skipped with a problem note; the other layers still apply. An unknown key or a wrong type is reported and the default stays.

The file has five sections: `pipeline`, `changeControl`, `routing`, `review` and `decisions`.

### `pipeline`

| Key | Default | Meaning |
| --- | --- | --- |
| `stages` | `plan`, `build`, `qa`, `ship` (no gates) | The stage list. Each item is `{ "id", "label", "gate"?, "requiresAgent"? }`. `requiresAgent` is a regex a subagent's type or description must match. |
| `auto` | `true` | Automatic stage moves. |
| `presets` | `{}` | Named stage lists, merged by name over the built-in `default` and `gsd`. |
| `approval` | `"auto"` | `"auto"` or `"ask"`. A saved `/lk approval` for the project wins. |
| `smallMaxFiles` | `3` | Files a small task may touch (1 to 20). |
| `continueOnApprove` | `true` | After a user approval that changed something, submit one prompt so the model carries on (see Continue after approval). `false` turns it off. |
| `nextHint` | `true` | Show the next-step line, a notice line in the chat after each answer (dim; Claude does not read it); see Next step after every answer. `false` turns it off; the hub, the Stage pane and `/lk status` still show the sentence. |

### `changeControl`

| Key | Default | Meaning |
| --- | --- | --- |
| `maxFilesPerTurn` | `10` | The base per-turn file limit (was 6 in the old mods). |
| `planSlack` | `10` | Added to the approved plan's file count. |
| `autoBudgetMax` | `40` | Largest planned count that auto approval covers. |
| `protected` | `docs/decisions/**` ask, `.env*` deny, `**/migrations/**` ask | Rules `{ "glob", "action": "ask" \| "deny" \| "off" }`. `"off"` removes a glob from the layer below. |
| `requirePlan` | `false` | Plan gate on or off. The GSD loop sets it. |
| `mergeGate` | `true` | Merge gate. |
| `requireGreenCi` | `true` | Hold a PR merge while its checks are not green. |
| `blockAmend` | `true` | Refuse `git commit --amend` on a shared commit. |
| `blockAddAll` | `false` | Refuse `git add -A` and similar when it would stage untouched files. |
| `countSubagents` | `false` | Count subagent edits toward the turn's limit. |
| `shipGate` | `true` | Ship gate. |
| `planPaths` | `.claude/plans/**`, `docs/plans/**`, `**/*.plan.md`, `**/*.plan.html` | Plan material. The scratchpad is always plan material too. |

### `routing`

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `null` | `true` or `false` sets whether routing is on at start. `null` is off, unless the stored `/lk on` or `/lk off` says otherwise. |
| `override` | `false` | When `true`, routing replaces a subagent's explicit `model`. When `false`, an explicit model stays. An inline `[role:x]` or `[model:x]` tag always wins. |
| `models` | `{ "haiku": "haiku", "sonnet": "sonnet", "opus": "opus" }` | Alias to model. Pin a full model id here to keep one model. |
| `roles` | `{}` (built-in table) | Role to `"alias-or-id"` or `{ "model", "keywords" }`. Roles are `recon`, `execute`, `verify`, `hard` and `default`. Built-in: recon → haiku, execute → sonnet, verify → sonnet, hard → opus, default → sonnet. Keyword lists are in `hooks/lib/routingConfig.ts`. |

### `review`

| Key | Default | Meaning |
| --- | --- | --- |
| `kinds` | `{}` (built-in table) | Per kind: `{ "target"?, "maxCycles"? }`. A missing value uses the kind's preset. |

Built-in presets, from `hooks/lib/reviewModel.ts`:

| Kind | Done by | Target | Max cycles |
| --- | --- | --- | --- |
| `critic` | score | 9.0 | 4 |
| `review` | items | | 3 |
| `plan` | items | | 2 |
| `qa` | items | | 3 |
| `copy` | score | 8.5 | 3 |
| `design` | score | 9.0 | 4 |

### `decisions`

| Key | Default | Meaning |
| --- | --- | --- |
| `watch` | `false` | The decision watch. It calls a model on qualifying turns; see [Footprint](#footprint). |
| `watchModel` | `"haiku"` | Model for the watch. |
| `watchMaxPerHour` | `20` | Hourly cap across sessions. |
| `watchMinChars` | `200` | Shortest turn the watch reads. |
| `file` | `""` | Log path relative to the project (inside it). `""` finds a log. Set from the project file only. |
| `format` | `"jsonl"` | `jsonl`, `markdown`, `brain-md` (an alias of `markdown`) or `journal-md`. Set from the project file only. |

The log is looked up in this order when `file` is empty: `docs/decisions/decisions.jsonl`, `.claude/brain/decisions.md`, `brain/decisions.md`, `DECISION_JOURNAL.md`. If none exists and `docs/decisions/` does, a `decisions.jsonl` is started there; otherwise the default is `.claude/decisions.jsonl`.

**One log per ticket.** Put `{ticket}` in `file` and each branch writes to its own file, named after the ticket key at the start of the branch name. For example, `<project>/.claude/loopkeeper.json`:

```json
{ "decisions": { "file": "docs/decisions/entries/{ticket}.jsonl", "format": "jsonl" } }
```

On branch `PROJ-421` or `PROJ-421-fix` decisions go to `docs/decisions/entries/PROJ-421.jsonl`, and their ids end with the key (`D-20261130-1655-PROJ-421`). The key is a project code in capitals, a dash and digits, then the end of the name or another dash: `feature/PROJ-421` and `PROJ-42x` have no key. With no key (or a detached HEAD, or git unavailable) decisions go to `.claude/decisions.jsonl` in jsonl, and `/lk-decisions` and the record result say why. A session that switches branch writes to the new ticket's file. Numbered ADR names such as `ADR-0080-slug.md` and ticket-key names such as `ADR-PROJ-421-slug.md` both count as ADRs when loopkeeper looks in `docs/decisions/`.

### Example

`<project>/.claude/loopkeeper.json`:

```json
{
  "pipeline": { "approval": "ask", "smallMaxFiles": 2 },
  "changeControl": {
    "maxFilesPerTurn": 12,
    "protected": [
      { "glob": "config/prod/**", "action": "deny" },
      { "glob": "**/migrations/**", "action": "off" }
    ],
    "blockAddAll": true
  },
  "routing": { "roles": { "hard": { "model": "opus" } } },
  "decisions": { "file": "docs/decisions/decisions.jsonl", "format": "jsonl" }
}
```

### Store keys and old settings

Session state is kept in the plugin store under `loopkeeper:<concern>:<key>`, for example the saved preset for a project (`loopkeeper:stage:preset:<project path>`) or the approval mode (`loopkeeper:stage:approval:<project path>`).

Nothing is migrated from the old mods. loopkeeper does not read `.claude/pipeline.json`, `change-control.json`, `gsd-orchestrator.json`, `decision-pad.json`, or their store keys, and it does not read the old review log. A fresh install starts from defaults. To carry settings over, copy the values by hand into `loopkeeper.json`: `pipeline.json` into `pipeline`, `change-control.json` into `changeControl`, `gsd-orchestrator.json` into `routing`, and `decision-pad.json` into `decisions`. Review kept its per-kind values in the store only, so there is nothing to copy for it.

## Footprint

The plugin's footprint, as `claude plugin validate --strict plugins/loopkeeper` reports it from the repository root (Claude Code 2.1.325, which splits a long list over several lines; older validators cut it at about 1,000 characters). The table gives each list whole.

| Area | What the plugin has |
| --- | --- |
| Hooks module | One: `./register.ts`, in `hooks/hooks.json`. |
| Hook events | `session.start` (interactive and not), `classic.SessionStart` (clear, resume, fork), `turn.start`, `turn.complete`, `prompt.submit` (the hold phrase, and the Ship approval spent by the person's next prompt; a Projects-thread message that is exactly `/lk approve` or `/lk gates ship ok`, run as that command, with its outcome added as context; the files a prompt @-mentions, found in the prompt's text; no prompt's text is changed), `prompt.context`, `tool.call` (`set_stage`, `review_cycle`, `review_item`, `review_status`, `record_decision`, `ExitPlanMode`, Read and NotebookRead, Glob and Grep, Edit, Write, MultiEdit and NotebookEdit, and one with no tool named), `tool.check` (Edit, Write, MultiEdit, NotebookEdit and Bash), `command.run` (`lk`, `loopkeeper`, `lk-reviews`, `lk-decide`, `lk-decisions`, `lk-files`), `agent.spawn`, `ui.open`, `ui.press` (the Hub item of a nav row; the hub's Files row and the Files nav item; the stage's request buttons, on the card above the prompt and in the Gates pane; the stage's review buttons, `review-more:`, `review-stop:`, and the pane's `more:` and `stop:`), `ui.render` (`AbovePrompt`, and the panes `loopkeeper-hub`, `loopkeeper-stage`, `loopkeeper-gates`, `loopkeeper-routes`, `loopkeeper-review`, `loopkeeper-decisions`, and `files`). |
| Gating hooks | 41. 39 have a `.catch`: a gate that errors refuses the call. The other two are the `ui.open` hooks that preload the Files pane and read the other mods' commands before the hub opens; each catches its own errors and passes the open on. |
| Calls (`$.…`) | `clock` (`after`, `every`, `now`); `command` (`list`, `register`, `run`: the hub runs another mod's command on the desktop); `env.get`; `fs` (`exists`, `list`, `read`, `stat`, `write`); `model.complete`; `process.run`; `prompt` (`fill`, `read`, `submit`); `session` (`cwd`, `id`, `messages`, `root`, `surfaces`, `version`); `store` (`get`, `set`, `delete`, `keys`); `tool` (`check`, `register`); `turn.abort`; `ui` (`ask`, `close`, `invalidate`, `log`, `open`, `panes`, `resolve`, `toast`). The code also reads `$.plugin.root`, a property, for the rules block. |
| State | 105 atoms under `loopkeeper`, read and written by the concerns. Shared atoms are declared by the same literal key in each file that reads them. |
| Store | Keys under `loopkeeper:`. |
| Env reads | `CLAUDE_MODS_DISABLE`, `HOME`. |
| Env writes | None. |
| Processes | `git status --porcelain`; `git branch --show-current`; `git symbolic-ref --short refs/remotes/origin/HEAD`; `git merge-base --is-ancestor HEAD @{u}`; `git rev-parse --show-toplevel`; `gh pr view [n] --json number,state`; `gh pr checks <n> --json name,bucket`. Read-only. |
| Files read | `~/.claude/loopkeeper.json`; `<project>/.claude/loopkeeper.json`; the decision log (one of the candidates above, or the set `decisions.file`); `.claude/loopkeeper-review.jsonl` before an append; folder listings and file stats in the project for the Files pane; a listing of `docs/decisions/` when looking for the decision log; existence checks on paths that tool calls name. |
| Files written | `.claude/loopkeeper-review.jsonl` (one line per review cycle); the decision log (new entries; the file is rewritten with the new text appended). Nothing else. |
| Model calls | `$.model.complete` from the decision watch only. The watch is off by default. When on, it uses `decisions.watchModel` (haiku) on the user's own session. |
| Prompts submitted | One framed prompt (`$.prompt.submit`, as the plugin's message, not the user's) after each user approval that changed something, each gate request the user answers, each gate card the user answers (Approve or Reject, or `/lk reject`), each `/lk gates` command the user runs that changes something, and each review loop grant or stop the user gives (its card, its pane or `/lk-reviews more`); at most one per turn, so the model carries on. Off with `pipeline.continueOnApprove: false`; never in a non-interactive session (no person at the prompt and no app surface attached) or with the kill switch on. An approval from a Projects thread submits no prompt: its outcome goes to Claude as context on the person's own message. |
| Network | None of its own. The `gh` queries reach GitHub through the `gh` CLI. |

The validator's own output, with the absolute path made relative to the repository root:

<details>
<summary><code>claude plugin validate --strict plugins/loopkeeper</code></summary>

```
Validating plugin manifest: plugins/loopkeeper/.claude-plugin/plugin.json

  ❯ types ./types/index.d.ts declares on $: nothing (no EngineInterface member)
  ❯ types ./types/index.d.ts declares state: loopkeeper.stageStages, loopkeeper.stageCurrent, loopkeeper.stageApproved, loopkeeper.stageVerified, loopkeeper.stageHistory, loopkeeper.stageAuto, loopkeeper.stageBand, loopkeeper.stageNow, loopkeeper.stageCwd, loopkeeper.stageSource, loopkeeper.stagePreset, loopkeeper.stagePlanDone, loopkeeper.stageShipOpen, loopkeeper.stageShipUsed, loopkeeper.stageSize, loopkeeper.stageVerdict, loopkeeper.stageApproval, loopkeeper.stageHoldPlan, loopkeeper.stageHoldBound, loopkeeper.stageHoldRejected, loopkeeper.stageHeld, loopkeeper.stageRejected, loopkeeper.stageAsked, loopkeeper.stageShipAnswered, loopkeeper.stageCarry, loopkeeper.stageCarryBy
  ❯ types ./types/index.d.ts declares state: loopkeeper.stageWaived, loopkeeper.stageFilesTouched, loopkeeper.stageSmallMax, loopkeeper.stagePlanPaths, loopkeeper.stagePlanFiles, loopkeeper.stageBudget, loopkeeper.stageLimits, loopkeeper.stageVersionNote, loopkeeper.stageDisabled, loopkeeper.stageContinueOnApprove, loopkeeper.stageTurnRunning, loopkeeper.stageContinuePending, loopkeeper.stageContinueSent, loopkeeper.stageInteractive, loopkeeper.stageHubCommands, loopkeeper.stageNextHint, loopkeeper.stageFocusHinted, loopkeeper.gateEnabled, loopkeeper.gateBand, loopkeeper.gateDisabled, loopkeeper.gateConfig, loopkeeper.gateSources, loopkeeper.gateConfigFiles, loopkeeper.gateConfigErrors
  ❯ types ./types/index.d.ts declares state: loopkeeper.gateTurnId, loopkeeper.gateTurnFiles, loopkeeper.gateTurnExtra, loopkeeper.gateTurnUnlimited, loopkeeper.gateTurnFired, loopkeeper.gateSessionFiles, loopkeeper.gatePlanOk, loopkeeper.gatePlanBy, loopkeeper.gateShipOk, loopkeeper.gateGrants, loopkeeper.gateLog, loopkeeper.gateSessionRaise, loopkeeper.gateRequests, loopkeeper.gateRequestSeq, loopkeeper.gateTurnSeq, loopkeeper.gateGlobGrants, loopkeeper.gateMergeSession, loopkeeper.gateShipOnce, loopkeeper.gateAnswered, loopkeeper.gateMergeCredit, loopkeeper.stageThreadApplied, loopkeeper.gateThreadApplied, loopkeeper.filesTouched, loopkeeper.filesActivity, loopkeeper.filesGit
  ❯ types ./types/index.d.ts declares state: loopkeeper.filesView, loopkeeper.filesListing, loopkeeper.routeMode, loopkeeper.routeLoop, loopkeeper.routeBand, loopkeeper.routeDecisions, loopkeeper.routeCounts, loopkeeper.routeRouted, loopkeeper.routeConfig, loopkeeper.routeDisabled, loopkeeper.reviewSubjects, loopkeeper.reviewCwd, loopkeeper.reviewBand, loopkeeper.reviewContext, loopkeeper.reviewDefaults, loopkeeper.reviewAnswered, loopkeeper.decisionCount, loopkeeper.decisionBand, loopkeeper.decisionTarget, loopkeeper.decisionEntries, loopkeeper.decisionStats, loopkeeper.decisionCwd, loopkeeper.decisionWatch, loopkeeper.decisionPending, loopkeeper.decisionTurnRecorded
  ❯ types ./types/index.d.ts declares state: loopkeeper.decisionTurnPrompt, loopkeeper.decisionPrefs, loopkeeper.decisionKinds, loopkeeper.decisionLogged, loopkeeper.decisionCapCard

Validating hooks: plugins/loopkeeper/hooks/hooks.json

  ❯ ./register.ts hooks: session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, tool.call{tool=mcp__loopkeeper__set_stage}, tool.call{tool=mcp__loopkeeper__review_cycle}, tool.call, prompt.submit, turn.start{}, turn.complete{}, tool.check{tool=Edit|Write|MultiEdit|NotebookEdit}, tool.call{tool=/"^(?:Edit|Write|MultiEdit|NotebookEdit)$"/}, command.run{command=lk}, command.run{command=loopkeeper}, ui.render{component=AbovePrompt} (default matcher key: plugin), ui.render{component=Pane, requestId=loopkeeper-stage} (default matcher key: plugin), ui.open{}, ui.press{plugin=?, element=hub} (default matcher key: component)
  ❯ ./register.ts hooks: ui.press{plugin=?, element=?} (default matcher key: component), ui.press{plugin=?, element=?} (default matcher key: component), command.run{command=lk-reviews}, ui.render{component=Pane, requestId=?} (default matcher key: plugin), session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, turn.start{}, tool.call{tool=ExitPlanMode}, tool.check{tool=Edit|Write|MultiEdit|NotebookEdit}, tool.check{tool=Bash}, prompt.context{}, command.run{command=lk}, command.run{command=loopkeeper}, prompt.submit{}, ui.render{component=AbovePrompt} (default matcher key: plugin), ui.render{component=Pane, requestId=?} (default matcher key: plugin)
  ❯ ./register.ts hooks: ui.render{component=Pane, requestId=loopkeeper-gates} (default matcher key: plugin), session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, tool.call{tool=/"^(?:Read|NotebookRead)$"/}, tool.call{tool=/"^(?:Glob|Grep)$"/}, tool.call{tool=/"^(?:Edit|Write|MultiEdit|NotebookEdit)$"/}, prompt.submit{}, command.run{command=lk-files}, command.run{command=lk}, command.run{command=loopkeeper}, ui.open{}, ui.press{plugin=?, element=panel-files|files} (default matcher key: component), ui.render{component=Pane, requestId=?} (default matcher key: plugin), ui.render{component=AbovePrompt} (default matcher key: plugin)
  ❯ ./register.ts hooks: ui.render{component=Pane, requestId=?} (default matcher key: plugin), session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, agent.spawn{}, prompt.context{}, command.run{command=lk}, command.run{command=loopkeeper}, ui.render{component=Pane, requestId=loopkeeper-routes} (default matcher key: plugin), ui.render{component=Pane, requestId=?} (default matcher key: plugin), ui.render{component=AbovePrompt} (default matcher key: plugin), session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, tool.call{tool=?}, tool.call{tool=?}, tool.call{tool=?}, command.run{command=lk-reviews}, command.run{command=lk}
  ❯ ./register.ts hooks: command.run{command=loopkeeper}, prompt.context, ui.render{component=AbovePrompt} (default matcher key: plugin), ui.render{component=Pane, requestId=?} (default matcher key: plugin), ui.render{component=Pane, requestId=loopkeeper-review} (default matcher key: plugin), session.start{isInteractive=true|false}, classic.SessionStart{source=clear|resume|fork}, command.run{command=lk-decide}, command.run{command=lk-decisions}, command.run{command=lk}, command.run{command=loopkeeper}, tool.call{tool=?}, turn.start, turn.complete, ui.render{component=AbovePrompt} (default matcher key: plugin), ui.render{component=Pane, requestId=?} (default matcher key: plugin)
  ❯ ./register.ts hooks: ui.render{component=Pane, requestId=loopkeeper-decisions} (default matcher key: plugin)
  ❯ ./register.ts answers its own command: command.run{command=lk-reviews}
  ❯ ./register.ts answers its own command: command.run{command=lk-decide}
  ❯ ./register.ts answers its own command: command.run{command=lk-decisions}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=mcp__loopkeeper__set_stage}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=mcp__loopkeeper__review_cycle}
  ❯ ./register.ts gating hook with .catch: tool.call
  ❯ ./register.ts gating hook with .catch: prompt.submit
  ❯ ./register.ts gating hook with .catch: tool.check{tool=Edit|Write|MultiEdit|NotebookEdit}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=/"^(?:Edit|Write|MultiEdit|NotebookEdit)$"/}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook without .catch: ui.open{}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk-reviews}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=ExitPlanMode}
  ❯ ./register.ts gating hook with .catch: tool.check{tool=Edit|Write|MultiEdit|NotebookEdit}
  ❯ ./register.ts gating hook with .catch: tool.check{tool=Bash}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook with .catch: prompt.submit{}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=/"^(?:Read|NotebookRead)$"/}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=/"^(?:Glob|Grep)$"/}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=/"^(?:Edit|Write|MultiEdit|NotebookEdit)$"/}
  ❯ ./register.ts gating hook with .catch: prompt.submit{}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk-files}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook without .catch: ui.open{}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: agent.spawn{}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=?}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=?}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=?}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook with .catch: classic.SessionStart{source=clear|resume|fork}
  ❯ ./register.ts gating hook with .catch: command.run{command=lk}
  ❯ ./register.ts gating hook with .catch: command.run{command=loopkeeper}
  ❯ ./register.ts gating hook with .catch: tool.call{tool=?}
  ❯ ./register.ts calls: $.clock.after (via continueAfter, scheduleAbort, submitContinue), $.clock.every, $.clock.now (via nowMs, nowOf, safeNow, tick), $.command.list (via readHubCommands), $.command.register, $.command.run (via openMod), $.env.get, $.fs.exists, $.fs.list (via findTarget, listFolder), $.fs.read (via allEntries, appendLog, findTarget, loadConfig, loadEntries, readConfig, record, textOf), $.fs.stat (via listFolder), $.fs.write (via appendLog, record), $.model.complete (via proposeFromTurn), $.process.run (via branchOf, gitBranches, gitGate, gitRoot, headIsPushed, openPr, refreshGit, repoTop), $.prompt.fill (via offer, offerGsd, offerMod), $.prompt.read (via offerGsd, offerMod)
  ❯ ./register.ts calls: $.prompt.submit (via submitContinue), $.session.cwd (via cwdOf, detect, init, load, loadAll, projectRoot, readConfig, recordBashWrites, runDir, sessionCwd), $.session.id (via answerRequest, appendLog, claimThread, sessionIdOf, sessionKey), $.session.messages (via turnTexts), $.session.root (via projectRoot, sessionRoot), $.session.surfaces (via askPlace, gatePlace, live, switchTo), $.session.version (via init), $.state.get, $.state.set, $.store.delete (via load, ownWord, persist), $.store.get, $.store.keys (via load)
  ❯ ./register.ts calls: $.store.set (via answerRequest, bandShared, claimThread, gatesCommand, lk, load, onCommand, ownWord, persist, routingStoreSet, setGatesBand, setOverride, stageStoreSet, storeSet), $.tool.check, $.tool.register, $.turn.abort (via scheduleAbort), $.ui.ask (via ask), $.ui.close, $.ui.invalidate, $.ui.log (via debugLog, init, logLine, logNotice, note), $.ui.open, $.ui.panes (via switchTo), $.ui.resolve, $.ui.toast (via loadConfig, toast)
  ❯ ./register.ts env writes: nothing
  ❯ ./register.ts env reads: CLAUDE_MODS_DISABLE, HOME
  ❯ ./register.ts state writes: loopkeeper.decisionBand, loopkeeper.decisionCapCard, loopkeeper.decisionCount, loopkeeper.decisionCwd, loopkeeper.decisionEntries, loopkeeper.decisionKinds, loopkeeper.decisionLogged, loopkeeper.decisionPending, loopkeeper.decisionPrefs, loopkeeper.decisionStats, loopkeeper.decisionTarget, loopkeeper.decisionTurnPrompt, loopkeeper.decisionTurnRecorded, loopkeeper.decisionWatch, loopkeeper.filesActivity, loopkeeper.filesGit, loopkeeper.filesListing, loopkeeper.filesTouched, loopkeeper.filesView, loopkeeper.gateAnswered, loopkeeper.gateBand, loopkeeper.gateConfig, loopkeeper.gateConfigErrors, loopkeeper.gateConfigFiles, loopkeeper.gateDisabled, loopkeeper.gateEnabled
  ❯ ./register.ts state writes: loopkeeper.gateGlobGrants, loopkeeper.gateGrants, loopkeeper.gateLog, loopkeeper.gateMergeCredit, loopkeeper.gateMergeSession, loopkeeper.gatePlanBy, loopkeeper.gatePlanOk, loopkeeper.gateRequestSeq, loopkeeper.gateRequests, loopkeeper.gateSessionFiles, loopkeeper.gateSessionRaise, loopkeeper.gateShipOk, loopkeeper.gateShipOnce, loopkeeper.gateSources, loopkeeper.gateThreadApplied, loopkeeper.gateTurnExtra, loopkeeper.gateTurnFiles, loopkeeper.gateTurnFired, loopkeeper.gateTurnId, loopkeeper.gateTurnSeq, loopkeeper.gateTurnUnlimited, loopkeeper.reviewAnswered, loopkeeper.reviewBand, loopkeeper.reviewContext, loopkeeper.reviewCwd, loopkeeper.reviewDefaults
  ❯ ./register.ts state writes: loopkeeper.reviewSubjects, loopkeeper.routeBand, loopkeeper.routeConfig, loopkeeper.routeCounts, loopkeeper.routeDecisions, loopkeeper.routeDisabled, loopkeeper.routeLoop, loopkeeper.routeMode, loopkeeper.routeRouted, loopkeeper.stageApproval, loopkeeper.stageApproved, loopkeeper.stageAsked, loopkeeper.stageAuto, loopkeeper.stageBand, loopkeeper.stageBudget, loopkeeper.stageCarry, loopkeeper.stageCarryBy, loopkeeper.stageContinueOnApprove, loopkeeper.stageContinuePending, loopkeeper.stageContinueSent, loopkeeper.stageCurrent, loopkeeper.stageCwd, loopkeeper.stageDisabled, loopkeeper.stageFilesTouched, loopkeeper.stageFocusHinted, loopkeeper.stageHeld, loopkeeper.stageHistory
  ❯ ./register.ts state writes: loopkeeper.stageHoldBound, loopkeeper.stageHoldPlan, loopkeeper.stageHoldRejected, loopkeeper.stageHubCommands, loopkeeper.stageInteractive, loopkeeper.stageLimits, loopkeeper.stageNextHint, loopkeeper.stageNow, loopkeeper.stagePlanDone, loopkeeper.stagePlanFiles, loopkeeper.stagePlanPaths, loopkeeper.stagePreset, loopkeeper.stageRejected, loopkeeper.stageShipAnswered, loopkeeper.stageShipOpen, loopkeeper.stageShipUsed, loopkeeper.stageSize, loopkeeper.stageSmallMax, loopkeeper.stageSource, loopkeeper.stageStages, loopkeeper.stageThreadApplied, loopkeeper.stageTurnRunning, loopkeeper.stageVerdict, loopkeeper.stageVerified, loopkeeper.stageVersionNote, loopkeeper.stageWaived
  ❯ ./register.ts state reads: loopkeeper.decisionBand, loopkeeper.decisionCapCard, loopkeeper.decisionCount, loopkeeper.decisionCwd, loopkeeper.decisionEntries, loopkeeper.decisionKinds, loopkeeper.decisionLogged, loopkeeper.decisionPending, loopkeeper.decisionPrefs, loopkeeper.decisionStats, loopkeeper.decisionTarget, loopkeeper.decisionTurnPrompt, loopkeeper.decisionTurnRecorded, loopkeeper.decisionWatch, loopkeeper.filesActivity, loopkeeper.filesGit, loopkeeper.filesListing, loopkeeper.filesTouched, loopkeeper.filesView, loopkeeper.gateAnswered, loopkeeper.gateBand, loopkeeper.gateConfig, loopkeeper.gateConfigErrors, loopkeeper.gateConfigFiles, loopkeeper.gateDisabled, loopkeeper.gateEnabled
  ❯ ./register.ts state reads: loopkeeper.gateGlobGrants, loopkeeper.gateGrants, loopkeeper.gateLog, loopkeeper.gateMergeCredit, loopkeeper.gateMergeSession, loopkeeper.gatePlanBy, loopkeeper.gatePlanOk, loopkeeper.gateRequestSeq, loopkeeper.gateRequests, loopkeeper.gateSessionFiles, loopkeeper.gateSessionRaise, loopkeeper.gateShipOk, loopkeeper.gateShipOnce, loopkeeper.gateSources, loopkeeper.gateThreadApplied, loopkeeper.gateTurnExtra, loopkeeper.gateTurnFiles, loopkeeper.gateTurnFired, loopkeeper.gateTurnId, loopkeeper.gateTurnSeq, loopkeeper.gateTurnUnlimited, loopkeeper.reviewAnswered, loopkeeper.reviewBand, loopkeeper.reviewContext, loopkeeper.reviewCwd, loopkeeper.reviewDefaults
  ❯ ./register.ts state reads: loopkeeper.reviewSubjects, loopkeeper.routeBand, loopkeeper.routeConfig, loopkeeper.routeCounts, loopkeeper.routeDecisions, loopkeeper.routeDisabled, loopkeeper.routeLoop, loopkeeper.routeMode, loopkeeper.routeRouted, loopkeeper.stageApproval, loopkeeper.stageApproved, loopkeeper.stageAsked, loopkeeper.stageAuto, loopkeeper.stageBand, loopkeeper.stageBudget, loopkeeper.stageCarry, loopkeeper.stageCarryBy, loopkeeper.stageContinueOnApprove, loopkeeper.stageContinuePending, loopkeeper.stageContinueSent, loopkeeper.stageCurrent, loopkeeper.stageCwd, loopkeeper.stageDisabled, loopkeeper.stageFilesTouched, loopkeeper.stageFocusHinted, loopkeeper.stageHeld, loopkeeper.stageHistory
  ❯ ./register.ts state reads: loopkeeper.stageHoldBound, loopkeeper.stageHoldPlan, loopkeeper.stageHoldRejected, loopkeeper.stageHubCommands, loopkeeper.stageInteractive, loopkeeper.stageLimits, loopkeeper.stageNextHint, loopkeeper.stageNow, loopkeeper.stagePlanDone, loopkeeper.stagePlanFiles, loopkeeper.stagePlanPaths, loopkeeper.stagePreset, loopkeeper.stageRejected, loopkeeper.stageShipAnswered, loopkeeper.stageShipOpen, loopkeeper.stageShipUsed, loopkeeper.stageSize, loopkeeper.stageSmallMax, loopkeeper.stageSource, loopkeeper.stageStages, loopkeeper.stageThreadApplied, loopkeeper.stageTurnRunning, loopkeeper.stageVerdict, loopkeeper.stageVerified, loopkeeper.stageVersionNote, loopkeeper.stageWaived

Plugin directory checks for plugins/loopkeeper. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

About these checks:

  ❯ hooks/hooks.json names a hooks module (a code file listed under `modules`). The plugin directory has rules of its own for such code, and these checks apply none of them, so passing here does not mean the directory accepts the plugin. The developer portal's own validation applies those rules.

These checks found nothing to report in what they looked at. The notes above say what they did not look at or apply.

The directory also runs a safety scan and a policy review that this command does not.

✔ Validation passed
```

</details>

## Notes for directory reviewers

The directory's validator listed these items for this plugin. Each bullet says what the code does and where. The plugin is six concerns wired from `hooks/register.ts`: stage (`hooks/stage.ts`), gates (`hooks/gates.ts`), files (`hooks/files.ts`), review (`hooks/review.ts`), routing (`hooks/routing.ts`) and decisions (`hooks/decisions.ts`).

- **Uses hooks** (warning `USES_HOOKS`). Listed for information: loopkeeper is a mod, and its hooks are how it works. Claude Code runs them on events: `tool.check` before an edit or a Bash call, `tool.call` after a call, `command.run` for `/lk` and the other commands, `prompt.submit` on the user's prompt, `ui.press` on a card or pane button, and `classic.SessionStart` at session start. The bullets below name each hook, what it decides and where.
- **Programs it runs** (warnings `MOD_RUNS_PROCESS`, `MOD_PROCESS_COMMAND_COMPUTED`). Only `git` and `gh`, read-only, through `$.process.run` with a timeout (`hooks/files.ts` line 203 is the first):
  - `hooks/files.ts`, for the Files pane: `git status --porcelain` and `git branch --show-current` (`refreshGit()`), and `git rev-parse --show-toplevel` (`gitRoot()`), in the session's directory.
  - `hooks/gates.ts`, only when a Bash call the model is about to run contains `git commit --amend`, `git add` of everything, `git merge`, `git push` or `gh pr merge`: `git branch --show-current` and `git symbolic-ref --short refs/remotes/origin/HEAD` (`gitBranches()`, to find the default branch), `git merge-base --is-ancestor HEAD @{u}` (`headIsPushed()`, for the amend rule), `git status --porcelain` and `git rev-parse --show-toplevel` (the add-all rule, `repoTop()`), and for `gh pr merge` with `requireGreenCi` on, `gh pr view [<number>] --json number,state` (`openPr()`) and `gh pr checks <number> --json name,bucket`.
  - `hooks/decisions.ts`, only when `decisions.file` holds the `{ticket}` placeholder: `git branch --show-current` in the session's directory, run by `branchOf()` (line 266), to pick the ticket's log file. It is the only program that file runs.

  The program names and flags are fixed text. Only two things vary: the directory (the session's, or the one the Bash command `cd`s into, `runDir()`) and the PR number, digits taken from the `gh pr merge <number>` command (`prNumber()` in `hooks/lib/shell.ts`) or from `gh`'s own answer. None of these commands writes to the repository. The `gh` calls reach GitHub through the user's own signed-in `gh`; the plugin never reads or handles that sign-in.
- **Local data and the conversation** (warnings `MOD_LOCAL_DATA_LEAVES`, `MOD_SESSION_DATA_LEAVES`; the scan names the `$.process.run` at `hooks/files.ts` line 203 as the way out). Nothing it reads goes into those commands beyond the directory and the PR number, and it has no network code of its own. It reads its config files (`~/.claude/loopkeeper.json`, `<project>/.claude/loopkeeper.json`), the decision log, the review log, and folder listings and file stats for the Files pane. It reads the conversation (`$.session.messages()` in `turnTexts()`, `hooks/decisions.ts` line 539) only for the decision watch, which is off by default (`decisions.watch`). When the user turns it on, a qualifying turn's last prompt and answer, with the most recent logged decisions, go to `$.model.complete` on `decisions.watchModel` (default `haiku`, `hooks/lib/watch.ts` line 25; the call is at `hooks/decisions.ts` line 602), through Claude Code to the model service the session already uses. The watch records minor decisions in the log; major ones wait in the band until the user records or skips them.
- **Files it writes** (warning `MOD_WRITES_BUILD_FILE`, note `MOD_WRITES_FILES`). Two files, both the user's own project notes, not build, start-up or settings files:
  - the decision log, in `record()` (its write is `hooks/decisions.ts` line 400): the first that exists of `docs/decisions/decisions.jsonl`, `.claude/brain/decisions.md`, `brain/decisions.md` and `DECISION_JOURNAL.md`, else a new `docs/decisions/decisions.jsonl` (when `docs/decisions/` holds ADRs) or `.claude/decisions.jsonl`, or the path the user sets in `decisions.file`, which must be a relative path inside the project. That path may hold `{ticket}`, such as `docs/decisions/entries/<ticket>.jsonl`; the git branch's ticket key fills it in (see "Programs it runs" above), so each ticket gets its own log, still the user's own project notes. With no key on the branch, decisions go to `.claude/decisions.jsonl`. Each write appends one entry and is refused if it would change existing text. It runs on `/lk-decide`, on the `record_decision` tool, and for minor decisions from the decision watch;
  - the review log, `<project>/.claude/loopkeeper-review.jsonl`: `appendLog()` (`hooks/review.ts` line 912, its write at line 931) adds one line per `review_cycle` call.
- **The permission hooks** (warning `MOD_HOOKS_PERMISSION_CHECK`). Three `tool.check` hooks: the gates on the edit tools (`hooks/gates.ts` line 1722), the gates on Bash (line 1743), and the growth guard (`hooks/stage.ts` line 2044). Each returns a fixed `{ decision: 'deny', reason }` or `next(e)` unread (the growth guard's error path returns a fixed `{ decision: 'ask' }`), so the user's own permission rules and prompts decide every other call.
  - Gates, on the edit tools and on Bash (`hooks/gates.ts`). They first ask Claude Code what the user's rules would answer (`$.tool.check({ tool, input })`, which runs no tool and opens no dialog), and pass a call those rules deny on untouched, neither asked about nor counted. That query runs the `tool.check` chain with the calling hook skipped; a refusal by a settings `PreToolUse` hook is not part of it, so the gates may still count such a call toward the per-turn file budget. Then they refuse: an edit before a plan is approved (only with `requirePlan`, off by default); an edit to a protected path whose rule is `deny` (default `.env*`); a shipping command (`git commit`, `git push`, `gh pr create`, `gh pr merge`, `gh release create`) until the user opens shipping; `git commit --amend` on a shared branch; `gh pr merge` while CI is failing or pending; and, with `blockAddAll`, a `git add` that would stage files the session did not touch. For a protected path whose rule is `ask` (defaults `docs/decisions/**`, `**/migrations/**`), an edit past the files-per-turn limit, and a merge or push to the default branch, they need the user's yes. In the terminal they put a question of their own to the user (`$.ui.ask`: **Allow once** / **Allow for session** / **Deny**, the limit's raise options, or **Merge** / **Cancel**) and refuse unless the user allows. Elsewhere (the desktop app, mobile, VS Code) they ask nothing: they raise a request, shown as a card above the prompt or in the Gates pane, and refuse. A request's buttons set a session grant or a one-time allowance (`gateGlobGrants`, `gateMergeSession`, `gateShipOnce`, `gateSessionRaise`) when the user presses them or runs `/lk approve`; a press is handled by the stage's `ui.press` hook (see Hooks on events below). With `-p` the refusal names the command the user runs instead: `/lk gates allow <path>`, `/lk gates max <n>`, `/lk approve`, or `/lk gates merge ok`, which lets the next merge or push through once; `/lk gates ship ok` opens shipping for the session. Past the limit, a refusal also ends the turn (`$.turn.abort`) so Claude stops. A gate that errors refuses the call (fails closed). The pre-query does not consult settings `PreToolUse` hooks or the auto-mode classifier, so a call that one of those refuses later can still have been asked about or counted.
  - The growth guard, on the edit tools (`hooks/stage.ts`). It refuses an edit that would take a task sized small past `pipeline.smallMaxFiles` distinct files (default 3) and moves the loop back to Plan; otherwise it returns `next(e)` unread. A `tool.call` hook on the same tools releases the path it reserved when the call was refused further down, including when the user declines the permission prompt and when the call threw: a refused file is not one the task touched.
- **The `/lk` command hooks** (warning `MOD_ANSWERS_PERMISSION`, at `hooks/files.ts` line 514, `hooks/gates.ts` line 1776, `hooks/review.ts` line 356 and two more). `/lk` (alias `/loopkeeper`) is one command shared by the six concerns. Each concern registers `command.run` hooks with the matchers `{ command: 'lk' }` and `{ command: 'loopkeeper' }` and passes the event (in most, with `next`) to a helper declared in the same file, `lk()`. The helper answers the subcommands its concern owns and calls `next(e)` with the same event for the rest; for the shared ones (`status`, `band`, `reload`) it calls `next(e)` and adds its own line to the answer. These hooks see only `/lk` and `/loopkeeper`, which the user types; they never change the command or its arguments, a setting or a permission. What they approve (`/lk approve`, `/lk gates plan ok`, `/lk gates ship ok`, `/lk gates merge ok`, `/lk gates allow <path>` and `/lk gates max <n>`) opens loopkeeper's own gates only, and `approve`, `plan ok`, `ship ok`, `merge ok`, `allow` and `max`, like the words that loosen a gate (`/lk gates off`, `ship gate off`, `plan required off`), count only when the user runs them (origin `composer` or `bridge`), not another plugin and not a command the SDK host sent with no person's stamp (origin `sdk`, such as another Claude session's prompt; `isPersonOrigin()` in `hooks/lib/names.ts`, [ADR 0018](../../docs/adr/0018-only-the-person-approves.md)). So do the stage's own words that loosen a gate: `/lk preset <name>`, `approval auto`, `waive`, a raised `small-max`, `/lk reset` while plan approval waits for the person, and `/lk off` and `/lk loop off`, which the stage's handler refuses before passing the event on. In a Claude Projects thread, where slash commands do not run, the session owner's message that is exactly `/lk approve` or `/lk gates ship ok` runs the same code from the `prompt.submit` hooks below ([ADR 0017](../../docs/adr/0017-approval-from-a-project-thread.md)); the same text in a plugin's prompt, another session's message or a tool's output does not. `/lk reject`, which keeps a stage gate closed and sends the model a carry-on prompt, is the user's only too. The stage's `/lk` handler awaits the gates' answer to `/lk gates` (`hooks/stage.ts` line 1711, `await next(e)` in its `gates` branch) and then carries on after it.
- **Allow buttons and the stage-gate cards** (warning `MOD_ANSWERS_PERMISSION`; the request press is the `ui.press` hook at `hooks/stage.ts` line 2329, the card's buttons are `pressGateCard()` at line 1235). Since 0.2.0 a request card has an **Allow** button, on the card above the prompt and in the Gates pane. A held call passes only after the user presses Allow, answers the terminal's question, or runs the `/lk` command that answers the request (`/lk approve`, `/lk gates allow <path>`, `/lk gates ship ok`, `/lk gates merge ok`). The press records a grant, and the held call passes on its next try if the grant covers it. Nothing presses a request on its own: no timer, hook or model call does, and Deny, or no answer, leaves the call refused. (This is about the gates' requests. The loop's own plan and budget approval in approval mode `auto`, which opens the plan gate on a validator's consistent verdict, is described under [The file budget](#the-file-budget).) The stage-gate cards follow the same rule for the loop. **Approve** runs `/lk approve`'s path for the gate (`/lk waive`'s for a verifier), so on the Ship gate it opens shipping, as `/lk approve` does. **Reject** runs `/lk reject`: nothing moves, the gate stays closed (or the verifier stays required), and rejecting the plan gate holds the plan until the user approves it. A card's button runs only when the user presses it.
- **The prompt it submits** (warning `MOD_DATA_LEAVES_BY_PROMPT`). After the user approves something that changes the loop (`/lk approve`, an approve button on the band or a pane, a gate request's button, a gate card's Approve or Reject or `/lk reject`, a `/lk gates` command, or a review loop's Allow more or Stop here, which allows more review passes or stops the loop), `continueAfter()` in `hooks/stage.ts` (line 1360) submits one prompt through `submitContinue()` (line 1322; the `$.prompt.submit` call is at line 1333), the only `$.prompt.submit` call site, framed as the plugin's message rather than the user's, so the model carries on: `<what the user did> <the outcome> Carry on with the task from where you stopped.` Two fixed sentences can take the place of the last part: after an Allow on a gate request, `Run the refused call again. Carry on with the task from where you stopped.` (`RUN_AGAIN` in `hooks/lib/gateRules.ts`), and after a rejection, the rejection's own sentence from `rejectAnswer()` in `hooks/lib/stageModel.ts`, such as `The user rejected the plan at the Validate plan gate. Do not move past it: ask the user what to change, revise the plan and have it validated again; only the user can approve it now.` For example: `The user ran /lk approve. Approved the Validate plan gate; the pipeline may now move past it. File budget: <n> files a turn (<planned> planned + <slack>). Carry on with the task from where you stopped.` Every part is a fixed sentence with a stage label, a file count, or a path, glob or command label, never the raw Bash command; it carries no file content and no conversation text. The one part the user typed is the note on `/lk reject <note>`, added as `Their note: …` (one line, cut to 200 characters). None is sent with `pipeline.continueOnApprove: false`, in a non-interactive session, or with the kill switch on, and only one is sent per turn. An approval from a Projects thread ([ADR 0017](../../docs/adr/0017-approval-from-a-project-thread.md)) submits nothing: the `prompt.submit` hooks of `hooks/stage.ts` and `hooks/gates.ts` attach its outcome to the person's own message as context, a fixed sentence naming the command and the outcome.
- **Slash commands it runs** (warning `MOD_RUNS_COMMAND`). `openMod()` in `hooks/stage.ts` runs `$.command.run({ command, args })` (line 1493) with one entry of the fixed `HUB_MODS` list, the commands of the set's add-ons, matched only on their `lk-` plugin ids (the old unprefixed ids are not matched; [ADR 0016](../../docs/adr/0016-lk-command-prefix.md)): `/lk-agents cards`, `/lk-budget`, `/lk-handoff show`, `/lk-attention`, `/lk-where`, `/lk-prs`, `/lk-secrets`. It runs one only when the user presses that add-on's item in the `/lk` hub, in the desktop app, and the item shows only when that add-on's command is installed. A bare `/lk-handoff` makes lk-handoff-guard write a handoff note; the others open their add-on's pane. On the terminal, or if the run is refused, it fills an empty prompt box with the command for the user to send instead. It runs no other command.
- **"Uses a credential from the user's machine"** (warning `MCP_FORWARDS_CREDENTIAL_ENV`, at `.claude-plugin/plugin.json`). No credential is read or sent. `plugin.json` holds the name, description, version, author, license, keywords, the repository and listing URLs, `metadata.minimumClaudeCode` and `types`: no credential, environment variable, `userConfig`, server or command. Earlier scans named two files instead. `hooks/lib/config.ts` reads nothing: it is the config parser, and its only credential-like text is the default protected-path rule `{ glob: '.env*', action: 'deny' }` (line 99), which refuses edits to `.env` files. `hooks/lib/classify.ts` builds no command: `escape()` (line 18) escapes the characters `.*+?^${}()|[]\` in the user's routing keywords so that `hasKeyword()` can match them as plain words in a subagent's description. The plugin reads two environment variables, `HOME` and `CLAUDE_MODS_DISABLE`.
- **Fields in `plugin.json`** (warnings `UNKNOWN_KEY`). `documentationUrl`, `supportUrl` and `privacyPolicyUrl` are listing fields the directory reads. `types` points at `types/index.d.ts`, the `$.state` contract that `claude plugin validate` checks. Claude Code ignores all four at load time.
- **Its tools answer their own calls** (warnings `MOD_ANSWERS_FOR_TOOL`, at `hooks/decisions.ts` line 1009, `hooks/review.ts` line 335 and `hooks/stage.ts` line 1832). These `tool.call` hooks serve the plugin's own registered tools, the way the mods API serves a registered tool (a hook on `{ tool: 'mcp__loopkeeper__<name>' }`): `record_decision`, `review_cycle`, `review_item`, `review_status` and `set_stage`. They answer only calls of those tools, with `{ result }`, or `{ deny }` for bad input; they stand in for no other tool.
- **Icon** (warning `UNREAD_ASSET_REFERENCED`, in this README; earlier `ICON_MISSING`). The icon is `.claude-plugin/icon.png` (512 × 512); its source is `docs/assets/icons/loopkeeper.svg` in the repo. This README names the two files only to say where the icon is. They are images; no hook, script or setting loads or runs them.
- **Download-and-run text** (warning `RUNTIME_FETCH_EXEC`, in `README.md` and `CHANGELOG.md`). Both are documentation. The plugin ships no script, server or settings command, and its hooks have no network code and download nothing; the only programs it runs are the read-only `git` and `gh` commands above.
- **Tools and commands it adds** (note `MOD_REGISTERS_SURFACES`). At session start: the tools `set_stage` (`hooks/stage.ts`), `review_cycle`, `review_item` and `review_status` (`hooks/review.ts`), and `record_decision` (`hooks/decisions.ts` line 904); the commands `/lk` and `/loopkeeper` (`hooks/stage.ts`), `/lk-files`, `/lk-reviews`, `/lk-decide` and `/lk-decisions`. It registers no agents.
- **Classic hooks** (note `MOD_HOOKS_POLICY_EVENT`). Every classic hook is `classic.SessionStart` with source `clear`, `resume` or `fork`, one per concern (`hooks/decisions.ts` line 949 is the first): those resets clear `$.state`, so each resets or reloads its concern's state and config, then passes the event on with `next(e)`. None alters settings, instructions or other hooks.
- **Hooks on events that are also calls** (note `MOD_HOOKS_OPERATION`). The `command.run` hooks match only the plugin's own commands (`lk`, `loopkeeper`, `lk-reviews`, `lk-decide`, `lk-decisions`, `lk-files`; for example `hooks/decisions.ts` line 960 for `lk-decide`). The stage's `ui.press` hooks (`hooks/stage.ts`) answer three kinds of press: `element: ['hub']` (line 2322) for the hub item of a nav row, `element: [REQUEST_KEY]` (line 2329) for a request's buttons on the card above the prompt and in the Gates pane, and `element: [REVIEW_KEY]` (line 2345) for a review loop's Allow more and Stop here buttons. A review press applies its answer first and then carries on the same way. The stage's `command.run` hook for `lk-reviews` (line 2364) does the same for `/lk-reviews more`, `stop` and `max`. A request press applies its answer and carries on before `next(e)`; the button's own handler in `hooks/gates.ts` does nothing. The `agent.spawn` hook (`hooks/routing.ts`) is spawn routing: off by default, it acts only while the user has GSD mode on (`/lk on`, or `routing.enabled: true`). It then may set the subagent's `model` from the user's routing config (a role chosen by keywords, or a `[model:…]` or `[role:…]` tag in the task) and changes nothing else; on any error the spawn goes through as asked. The `prompt.submit` hooks never change a prompt's text: `hooks/stage.ts` looks in a prompt the user sent for a hold phrase such as "wait for approval", and spends the Ship approval on the person's next prompt (state only, the prompt is unchanged); for a Projects-thread message from the session owner that is exactly `/lk approve` (`hooks/stage.ts`) or `/lk gates ship ok` (`hooks/gates.ts`), they run that command's own code and add one fixed sentence of context with the outcome ([ADR 0017](../../docs/adr/0017-approval-from-a-project-thread.md)); and `hooks/files.ts` finds the `@path` mentions in the prompt's text and lists the files that exist as opened in the Files pane. The other `tool.call` hooks (`hooks/files.ts`, `hooks/stage.ts`, and `ExitPlanMode` in `hooks/gates.ts`) observe calls and return what `next(e)` gave back, unchanged.
- **Calls named in text** (note `MOD_CALL_NAMED_IN_TEXT`). The scan lists `tool.call`, `tool.check` and `agent.spawn` as named only in text, at `hooks/files.ts`. In that file `tool.call` is named in the header comment (line 3), which describes its own `tool.call` hooks. The plugin does hook all three events, in the files described above.
- **A watched word** (note `MOD_SPELLING_IN_TEXT`, `hooks/lib/shell.ts`). `eval` appears in comments (lines 19, 27 and 120) and in two regular expressions (lines 20 and 122) that recognise a Bash command that runs another through eval or through a shell's -c flag, so the gates can read the command inside. The plugin never calls `eval`.

## Kill switch and failing closed

- `CLAUDE_MODS_DISABLE=loopkeeper` (or `all`, or a comma list containing either) turns off the enforcing hooks: the gates, the growth guard, spawn routing, and the Files pane's tracking and band line. The bands say so. The commands still register, so `/lk` can explain the state, and `/lk-files` still opens.
- `/lk gates off` turns off the gates for the session only.
- The gates fail closed. If a gate hook errors, the call is refused with this message: "loopkeeper: the gates failed (<kind>: <msg>) and refused this call rather than let it through unchecked. Tell the user; they can run /lk gates off, or set CLAUDE_MODS_DISABLE=loopkeeper." Spawn routing fails open instead: if it errors, the subagent starts with the model it was given.
- `ExitPlanMode` still approves the plan (not the planned file budget; see [The file budget](#the-file-budget)).

## Troubleshooting

- **No loopkeeper lines above the prompt.** The band above the prompt is one chain shared by every plugin, in load order. A plugin whose band hook returns its own line without calling `next(e)` hides every band after it. Run `/lk status` to see the same lines as text, and switch the other plugin off for the project (`enabledPlugins` in `.claude/settings.json`) to check.
- **`/lk approve` says only the person can approve, though you typed it.** The command reached loopkeeper as the SDK host's (origin `sdk`), not stamped as yours: a `claude -p` run, an Agent SDK program, or, as expected, the desktop app on Claude Code 2.1.294, whose typed commands carry no stamp. The same holds for every person-only word, `/lk off` and `/lk preset <name>` included. Use the card's Approve button, the terminal, or Claude Code 2.1.295 or later ([ADR 0018](../../docs/adr/0018-only-the-person-approves.md)).
- **A plugin change did not take effect.** `/reload-plugins` picks up a newly enabled plugin, but a plugin that is already running may stay loaded until the next session.

## Tests

From this folder, `plugins/loopkeeper/`:

```sh
claude plugin validate --strict .   # manifest, hooks and types; warnings are errors
claude plugin test .                # every tests/*.test.ts
```

At the repository root, `claude plugin validate --strict .` checks the marketplace manifest.

All of these run with an empty `HOME` and `CLAUDE_CONFIG_DIR`, with no login and no network. CI ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) runs them on Node 22:

- The `test` job is required and installs `@anthropic-ai/claude-code@2.1.294` ([ADR 0010](../../docs/adr/0010-ci-pinned-with-canary.md)).
- The `canary` job installs the latest release and may fail. It flags API drift.

## Docs

- [docs/architecture.md](../../docs/architecture.md): the hooks module, the six concerns, shared state, the `/lk` chain.
- [docs/loop.md](../../docs/loop.md): the loop, presets, sizing, gates, the verifier, approval and the file budget, with a worked large task.
- [docs/renderings.md](../../docs/renderings.md): text renderings of the bands, the hub, every pane and the next-step line, in the terminal and on the desktop, drawn by the test kit.
- [docs/adr/](../../docs/adr/README.md): the architecture decision records.
- [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](../../CONTRIBUTING.md), [SECURITY.md](../../SECURITY.md), [LICENSE](LICENSE).

## Credits

loopkeeper borrows code from two MIT plugins. Full notices are in [LICENSE](LICENSE).

- The shell reader (`hooks/lib/shell.ts`) is taken from the merge-gate mod of [hamzafer/claude-code-mods](https://github.com/hamzafer/claude-code-mods) (MIT, Hamza Zafar), unchanged.
- The Bash write-target parser and per-turn file set, the ask-or-deny with turn abort, and the kill switch and fail-closed pattern come from the scope-guard mod of [yash-gadodia/claude-mods](https://github.com/yash-gadodia/claude-mods) (MIT, Yash Gadodia).

The five mods that loopkeeper replaces were the author's own.

## Related work

Other Claude Code plugins cover parts of this ground. Plan review: gemini-plan-review and exam-gate. Review loops: oakoss review-cycle and verify-loop. Model routing: jev-model-router, effort-router and team-orchestrator. Budgets: budget-governor and budget-guard. Decision and handoff records: ruflo-adr, ctx-handoff and compact-handoff. Agent dashboards: claude-deck, agentpane and flightdeck. Commit guards and status lines: gsd-status-mod and similar plugins. The markdown frameworks, get-shit-done and superpowers, describe a similar loop in prompts. loopkeeper enforces its rules in hooks that share state, so a plan gate, a file budget or a ship gate does not depend on the model reading an instruction.

## License

MIT. See [LICENSE](LICENSE).
