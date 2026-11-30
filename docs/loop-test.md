# Manual Webhook Loop-Breaker Verification Guide

Use this 5-step smoke test on a **throwaway GitHub repository** before enabling direct commits or live webhooks on active repositories.

## Prerequisites

- Deploy or tunnel the PushDoc API server (`pnpm --filter server start`) with `FORCE_PR_MODE=true`, `OWN_REPOS_ONLY=true`, and `LLM_ENABLED=true`.
- Ensure your Redis instance is reachable and clean for the test repository.

## 5-Step Manual Test

1. **Connect a throwaway repo and wait for initial ingest**
   - Connect `your-org/pushdoc-loop-test` in the PushDoc dashboard.
   - Verify `ActiveRepo.ingestStatus` transitions to `"ready"` and Qdrant collection `repo-<repoId>` exists (`200`).

2. **Push a normal code commit to the default branch (`main`)**
   - Push a small source file change (not `README.md`) to `main`.
   - Confirm `/api/github/webhookhandler` returns `200 Webhook processed`, a single generation job runs, and PushDoc opens a PR (or commits with `chore: auto-update README via PushDoc [skip ci]`).

3. **Verify bot-commit & README-only loop breakers**
   - Merge or push the generated `README.md` commit containing `[skip ci]` / `auto-update README` to `main`, or push a manual edit touching **only** `README.md`.
   - Check the GitHub webhook **Recent Deliveries** log and server logs: PushDoc must respond `200 Bot commit ignored` or `200 README-only push ignored` and enqueue **zero** BullMQ jobs.

4. **Verify non-default branch & duplicate delivery guards**
   - Push a commit to a feature branch (e.g., `test/loop-check`): confirm server logs `Non-default branch ignored`.
   - Click **Redeliver** on an earlier webhook delivery in GitHub Settings -> Webhooks: confirm server responds `200 Duplicate delivery ignored` using the 24-hour Redis `X-GitHub-Delivery` key.

5. **Verify 10-minute cooldown (latest SHA wins) & clean up**
   - Push two code commits (`commit-A`, then `commit-B` 10 seconds later) to `main`.
   - Confirm `commit-A` queues immediately while `commit-B` logs `Cooldown active — latest commit queued` and schedules a delayed flush job (`cooldown:<repoId>:<window>`), without exceeding 1 flush per 10 minutes.
   - Disconnect the throwaway repo in PushDoc and delete the repository when finished.
