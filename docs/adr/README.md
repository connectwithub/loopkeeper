# Architecture decision records

- [0001](0001-one-hooks-module-six-concerns.md) One hooks module wires six concern files.
- [0002](0002-command-names.md) `/lk` and `/reviews` replace the names the built-ins refuse. (amended by 0016)
- [0003](0003-one-config-file-and-store-prefix.md) One config file, one store prefix, no migration.
- [0004](0004-stage-machine-always-present.md) The stage machine is always present; fallbacks and sends removed.
- [0005](0005-one-approval-mode-and-plan-list.md) One approval mode and one plan-material list.
- [0006](0006-decision-watch-off-and-format-names.md) The decision watch is off by default; neutral format names.
- [0007](0007-minimum-claude-code-version.md) Minimum Claude Code version without a manifest field.
- [0008](0008-kit-v2-readable-ui.md) Kit v2: theme keys, frames, no fills.
- [0009](0009-kill-switch-and-fail-closed.md) The kill switch covers every enforcing hook; the gates fail closed.
- [0010](0010-ci-pinned-with-canary.md) CI pinned to 2.1.294 with a canary on the latest release.
- [0011](0011-plan-scoped-file-budget.md) A file budget that follows the approved plan.
- [0012](0012-continue-after-approval.md) After a user approval, one framed prompt carries the task on.
- [0013](0013-kit-v3-svg-and-theme-fills.md) Kit v3: Svg pictures where the surface has them, theme-key pill fills.
- [0014](0014-hub-and-keys.md) `/lk` opens a hub; a nav row and digit keys link every pane.
- [0015](0015-core-and-add-ons.md) One marketplace: the core plus add-on plugins, each in `plugins/<name>`.
- [0016](0016-lk-command-prefix.md) Every command except `/lk` takes the `lk-` prefix.
- [0017](0017-approval-from-a-project-thread.md) `/lk approve` and `/lk gates ship ok` typed as a whole message in a Claude Projects thread.
- [0018](0018-only-the-person-approves.md) Only the person approves: a `/lk` command from the SDK host (origin `sdk`) does not.
