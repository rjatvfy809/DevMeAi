---
trigger: always_on
description: Always visually inspect frontend, UI, layout, CSS, and graphics changes in the browser before reporting completion.
---

# Frontend & Graphics Visual Verification Rule

For any task involving frontend code, UI, layout, CSS, styling, animations, scrolling, icons, fonts, or graphics:

1. Always open and inspect the live page in the browser (`browser` subagent) after making changes, and review the resulting screenshot before telling the user the task is done.
2. When editing a file while the Vite dev server is running, make edits atomically (one `write_file` or one `edit_file` with `Edits`), never multiple separate `edit_file` calls to the same file in parallel, to avoid Vite HMR caching an intermediate state.
