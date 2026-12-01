<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Claude Code / Codex 共通の作業入口

作業開始時は `collaboration/README.md`、`collaboration/PROJECT.md`、
`collaboration/STATUS.md`、`collaboration/WORKLOG.md` の直近の記録を読むこと。
共有ルールは `collaboration/README.md` に従い、ユーザーの最新指示を優先する。
終了時は STATUS と WORKLOG を更新し、未確認事項・本番反映の有無を明記する。
この追記と既存の Next.js 自動生成ブロックを保持すること。
