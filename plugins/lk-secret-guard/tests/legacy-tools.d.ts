// Tools older Claude Code builds send that 2.1.325's built-in table no longer lists; tests only.
declare module 'claude-code' { interface McpToolInputs { MultiEdit: { file_path: string; edits: { old_string: string; new_string: string; replace_all?: boolean }[] } } }
export {}
