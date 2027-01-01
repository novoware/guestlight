---
name: release
description: Merge the current branch into main and deploy it, with checks. Only the user starts this, by typing /release.
disable-model-invocation: true
---

# Release the current branch

Typing `/release` is the user's approval to merge the current branch into `main` and deploy it. Don't ask again for that. The approval does not cover the stops below, and it does not cover deploying `firestore.rules` or writing to the live Firebase project.

Do the steps in order. When a step says stop, say why and end there. Don't work around it (no `--admin`, no `--force`, no skipping or editing checks, no committing the user's changes for them).

## 1. Check the branch

```bash
git branch --show-current
git -C "$(git rev-parse --show-toplevel)" status --porcelain -- . ':(exclude).claude/worktrees'
```

Stop if the branch is `main` (or empty, a detached HEAD), or if the second command prints anything. List what is uncommitted. `.claude/worktrees` holds other checkouts, so it doesn't count.

## 2. Push and open the pull request

```bash
git push -u origin HEAD
gh pr list --head "$(git branch --show-current)" --base main --state open --json number,url
```

If the push is rejected, stop. Reuse the open pull request if there is one. Otherwise create it against `main` with `gh pr create`, with a title and a description of what the branch changes (pass the body on stdin with `--body-file -`), ending with the attribution line if the session gives one.

## 3. Wait for the checks

Note the head commit (`git rev-parse HEAD`) and confirm the pull request's `headRefOid` matches it.

```bash
gh pr checks <number> --watch --fail-fast
```

Checks can take a minute to appear after a push. If none are reported, try again for up to 3 minutes.

Stop, without merging, if:
- any check failed or was cancelled: show the check's name and the relevant lines of `gh run view <run-id> --log-failed`;
- no checks ran: say so, and why if you can tell (for example, a merge conflict stops the CI workflow from starting);
- checks are still running after the command can no longer wait: keep waiting, never merge on a pending check.

## 4. Firestore rules

```bash
gh pr diff <number> --name-only
```

If `firestore.rules` is listed, show its diff, stop, and ask the user to review it. Go on to step 5 only after they say it is approved. Remember that the rules changed, for step 7.

## 5. Merge

```bash
gh pr merge <number> --merge --match-head-commit <head-sha>
gh pr view <number> --json state,mergeCommit
```

Use a merge commit, never squash or rebase. If the merge is refused, stop and show the reason. Don't delete the branch.

## 6. Watch the deploy

Find the Deploy run for the merge commit, not just the latest run. It can take a few seconds to appear.

```bash
gh run list --workflow deploy.yml --commit <merge-sha> --json databaseId,status,conclusion,url
gh run watch <run-id> --exit-status
```

If it fails, re-run it once with `gh run rerun <run-id>`, wait a few seconds, and watch it again. If it fails a second time, stop and show the log from `gh run view <run-id> --log-failed`. Say plainly that the branch is merged but the live site was not updated.

If no run appears within a few minutes, stop and say so.

## 7. Report

Say that it's done, with the pull request and the Deploy run links, and whether a re-run was needed.

If `firestore.rules` changed, remind the user that the deploy does not publish rules, and that they need to run this themselves from an up-to-date `main`:

```bash
npx firebase deploy --only firestore:rules --project <your-project-id>
```
