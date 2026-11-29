---
id: cleanup-task
title: Cleanup Isolated Environment
phase: extract
lifecycle: any
kind: gate
promotes: any
checks: []
irreversible:
  - "powershell -ExecutionPolicy Bypass -File \"$WT\" cleanup -Merged"
exits:
  - to: isolated-task
    when: cleanup is completed and ready for the next task
---

# Cleanup Isolated Environment

## Purpose

PR がマージされた後に、不要になった `.worktrees/<branch>` 環境を安全に一括クリーンアップします。

## Steps

> **前提**: ステップ 1 の実行前に、`worktree-isolate` スキル（`skills/worktree-isolate/SKILL.md` または `.agents/skills/worktree-isolate/SKILL.md`）の「スクリプトパスの解決方法」に従って `$WT` 変数を設定してください。

1. 対象 PR が `main` / `master` にマージ済みであることを確認する。
   - `gh pr view <number> --json state,baseRefName`（`state` が `MERGED` かつ `baseRefName` が `main` または `master` であること）または `powershell -ExecutionPolicy Bypass -File "$WT" list`（`MERGED (base: main)` / `(base: master)` であること）
2. [human-gate] ユーザーに「マージ済みの worktree 環境をクリーンアップしますか？」と確認する。
3. [irreversible] 承認後、**メインツリー（リポジトリのルート）で** マージ済み環境を一括削除する（タスクの worktree 内では実行しない）：
   - `powershell -ExecutionPolicy Bypass -File "$WT" cleanup -Merged`
   - ベースブランチが `master`（`main` が存在しない）で `gh` が利用できない場合は `-Base master` を指定する：
     `powershell -ExecutionPolicy Bypass -File "$WT" cleanup -Merged -Base master`

## Done when

- マージ済みの worktree ディレクトリおよびセッション紐付けが正常に削除されていること。

## Reply with

- クリーンアップ完了の報告と、削除されたブランチ／ディレクトリの一覧。
