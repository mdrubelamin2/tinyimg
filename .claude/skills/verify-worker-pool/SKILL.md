---
name: verify-worker-pool
description: Model-checks the optimizer WorkerPool task bookkeeping (src/workers/worker-pool-v2.ts) in TLA+. Use when a change touches WorkerPool, its callbacks in worker-coordinator.ts, or the cancel and remove calls in image-store.ts, before trusting that queued images are never lost, doubled or stranded.
---

# Verify the worker pool

## The property

Every optimization task handed to `WorkerPool` ends in exactly one outcome, the pool never runs more tasks than its limit, no result is ever reported for a task that was cancelled, and queued work is never left waiting with nothing running.

If this breaks, a user sees an image stuck at "processing" forever, a stale result overwriting a newer one after they change options, or the same image reported twice.

Seven invariants in `model/WorkerPool.tla` state it.

- `NoDoubleDelivery`, a task reports at most one outcome.
- `NoDeliveryAfterCancel`, a cancelled or removed task reports none.
- `RunningWithinLimit`, running tasks never exceed the limit, checked when the limit does not change at runtime.
- `ActiveRegistered`, every running task is the one the pool has recorded for its key.
- `WorkerAccounting`, the pool never believes it has fewer workers than it is using.
- `NoStrandedWork`, with nothing running and no timer armed, the queue is empty.
- `TypeOK`, a well-formedness check of the model itself.

## Run it

```sh
.claude/skills/verify-worker-pool/scripts/check.sh all
.claude/skills/verify-worker-pool/scripts/drift.sh
```

`check.sh baseline` runs in about 10 seconds and is the check to run on every relevant change. It needs Java 11 or newer. The first run downloads TLC 1.7.4 into `~/.cache/tinyimg-verify` and verifies its sha256.

`check.sh trace <cfg name in model/>` prints the full counterexample for one configuration.

`check.sh mirror Const=Value ...` reruns every baseline with model constants overridden, for example `mirror MutStartAtLimit=TRUE`. Use it to apply a code change that has a mutation switch to the model.

Read every result with the pstack `/statechart` skill. It turns a violation into its shortest path in plain words, and on a pass it draws how the pool moves between states. Use its own instructions for commands and options.

## Results at the sync commit

Bounds, small scope on purpose. Three task keys on two items, at most four submissions, limit of 1 or 2 (limit changing between 1 and 2 in one run), one warmup, `destroy` possible.

| Run                                | Outcome               |
| ---------------------------------- | --------------------- |
| baseline, limit 2                  | holds, 122,784 states |
| baseline, limit 1                  | holds, 83,640 states  |
| baseline, limit changes at runtime | holds, 274,368 states |

A pass means these properties hold for every ordering inside those bounds and under the assumptions below. It says nothing about larger queues, real timing or code outside the table.

### Findings, each breaks when an assumption is dropped

These are expected failures that `check.sh findings` reproduces. If one stops failing, the model or the code changed meaning, so investigate.

1. **The pool silently depends on callers never submitting a key that is queued or running.** Steps, `addTask("a:png")`, `addTask("a:png")`, then `pump` starts both. `active` is a `Map` keyed by `id:resultId`, so the second `set` overwrites the first. The first task keeps running with no record, so the pool runs more workers than `maxConcurrent`, and the first completion deletes the second task's record, which makes the second result get dropped. Today `dispatchRowToPool` in `worker-coordinator.ts` avoids this by moving rows from pending to processing before calling `addTask`. The model does not verify that guard.
2. **The stale-result guard is keyed by task key, not by run.** Steps, task A runs on key K, `cancelTask(K)`, `addTask` for K again starts task B, then A's result arrives after all. `runTask` checks `this.active.has(key)`, finds B's record, reports A's result and deletes B's record, so B's result is later dropped. This cannot happen while `terminateWorkerForTask` really stops A's result from reaching the page, which the model assumes (A1).
3. **A throwing callback reports one task twice.** `runTask` calls `callbacks.onMessage` inside the same `try` that has the error handler. If `onMessage` throws after the result was delivered, the `catch` still sees the task active, calls `onError`, kills the worker and reports the task a second time. `onMessage` runs `applyWorkerResult`, which writes to Legend State inside `batch`, and store observers run synchronously, so a throw in any of them reaches this path. Not observed in practice.

## Assumptions the model makes

- **A1.** After `cancelTask` or `abortInFlightForItem`, the cancelled worker's result never reaches the page (`worker.terminate()` plus `port.close()`). Relaxed by `finding-late-result.cfg`.
- **A2.** The pool callbacks (`onMessage`, `onError`, `onActiveCountChange`) never throw. Relaxed by `finding-throwing-callback.cfg`.
- **A3.** The caller never submits a key that is queued or running. Relaxed by `finding-duplicate-keys.cfg`.
- **A4.** A worker either answers or throws. A worker that dies without any error holds its slot forever. This is not modeled and is a real gap.
- **A5.** The two stagger delays, `MIN_WORKER_STAGGER_MS` and `DYNAMIC_SCALE_DELAY_MS`, are one abstract "enough time has passed" flag, `canCreate`, and the real timer is `timerArmed`. Real delays never stall less than the model does, so this over-approximates waiting.
- **A6.** Idle workers are interchangeable, and `terminate()` of a busy worker removes exactly that worker.

## What is not covered

The coordinator's scheduling in `processNextAsync` (capacity math, the `await` gaps between reading the queue and dispatching), the persist chain in `storage-sync.ts`, Legend State observer behavior, real timing, and worker crashes with no error event.

## Code and model correspondence

Line numbers are at the sync commit, in `src/workers/worker-pool-v2.ts` unless a file is named.

| Model action or definition        | Code                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `AddTask`                         | `addTask` L97-100, called from `worker-coordinator.ts:313`                                                            |
| `PumpLoop`, `Step`, `HasCapacity` | `pump` L185-243. Loop condition L190, idle-worker reuse L191-202, stagger timer L204-222, new worker L226-238         |
| `CancelTask`                      | `cancelTask` L102-118 with `terminateWorkerForTask` L318-329, called from `image-store.ts:102`                        |
| `RemoveTasksForItem`              | `removeTasksForItem` L138-140, called from `image-store.ts:90`                                                        |
| `AbortInFlightForItem`            | `abortInFlightForItem` L79-95, called from `image-store.ts:210`, `:242`, `:281`                                       |
| `CompleteRunning`                 | `runTask` success path L297-309, stale guard L301-304, `cleanup` L272-277, `releaseWorker` L245-260                   |
| `FailRunning`                     | `runTask` catch L310-315 into `handleError` L279-285                                                                  |
| `CompleteThenCallbackThrows`      | `runTask` L306, `onMessage` inside the `try` L287-315                                                                 |
| `CompleteLate`                    | no code, it is assumption A1 relaxed                                                                                  |
| `TimerFire`                       | timer armed at L216-220                                                                                               |
| `SetLimit`                        | `setConcurrencyLimit` L142-147, called from `cpu-pressure.ts:35`, which `OBSERVE_PRESSURE = false` currently disables |
| `PrimeStart`, `PrimeDone`         | `warmup` L149-153 and `primeWasmIdleWorker` L159-183, called from `session-bootstrap.ts:14`                           |
| `IdleExpire`                      | idle timeout in `releaseWorker` L250-258                                                                              |
| `Destroy`                         | `destroy` L120-136, called from `destroyPool` in `worker-coordinator.ts`                                              |
| Callback wiring                   | `getPool` in `worker-coordinator.ts` L173-190                                                                         |

Mutation switches in the model, each mirrors one code change and must fail a specific invariant. `check.sh mutations` runs them.

| Switch                 | Code change it mirrors                                                 | Caught by               |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------- |
| `MutStartAtLimit`      | `this.active.size < this.maxConcurrent` becomes `<=` in `pump`         | `RunningWithinLimit`    |
| `MutNoStaleGuard`      | remove the `if (!this.active.has(key))` early return in `runTask`      | `NoDeliveryAfterCancel` |
| `MutNoPumpAfterCancel` | remove `void this.pump()` from `cancelTask` and `abortInFlightForItem` | `NoStrandedWork`        |
| `MutReleaseTwice`      | call `releaseWorker` twice for one finished task                       | `WorkerAccounting`      |

## When you change the covered code

Run `scripts/drift.sh`. It compares the covered files in `COVERED_FILES` with `SYNC_COMMIT` and prints the diff.

1. **No drift.** Run `check.sh baseline`. A failure is a real bug, or a model that was wrong from the start, so read the counterexample as steps in the code's words.
2. **Drift in the covered functions.** Decide whether the change alters a row of the table above. If it matches a mutation switch, run `check.sh mirror <switch>=TRUE`. Otherwise mirror it in `model/WorkerPool.tla` the same way the table does (a changed guard becomes a changed guard, a new call to `pump` becomes a new `PumpLoop` in that action), then run `check.sh all`.
3. **The baseline now fails.** First check that the model really mirrors your change. If it does and the counterexample is a legal run of the code, you found a bug. Report it with the steps. Do not weaken an invariant or a model until it passes.
4. **The change is intended and the invariant no longer applies.** Change the invariant and say why in the commit message.
5. **A new way of ending a task or calling the pool.** Add an action for it and a mutation that breaks it.

Move `SYNC_COMMIT` forward only after you confirm the model describes the code at the new commit. Do not move it only to silence `drift.sh`.

Removing the `this.active.has(key)` guard in `runTask` is not caught by the baseline, because assumption A1 makes that guard dead code. `check.sh mirror MutNoStaleGuard=TRUE LateResultsPossible=TRUE` shows what the guard protects against if A1 ever fails. Treat any change near that guard as a change to A1 and say so.

A violation is a modeling error, not a code bug, when the trace uses a step the code cannot take. The usual cause is a guard in the code that the model leaves out, such as the idle-versus-new-worker choice in `pump`.

## Files

- `model/WorkerPool.tla`, the model, with no comments. The table above is the commentary.
- `model/*.cfg`, one TLC configuration per run. `baseline-*` must hold, `finding-*` are expected to fail.
- `scripts/check.sh`, runs the checks. `scripts/drift.sh`, reports covered-file drift.
- `SYNC_COMMIT` and `COVERED_FILES`, the coverage record `drift.sh` reads.
