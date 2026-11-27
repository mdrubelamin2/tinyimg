---
name: verify-worker-pool
description: Model-checks the optimizer WorkerPool task bookkeeping (src/workers/worker-pool-v2.ts) in TLA+. Use when a change touches WorkerPool, its callbacks in worker-coordinator.ts, or the cancel and remove calls in image-store.ts, before trusting that queued images are never lost, doubled or stranded.
---

# Verify the worker pool

## The property

Every optimization task handed to `WorkerPool` ends in exactly one outcome, the pool never runs more tasks than its limit, no result is ever reported for a task that was cancelled or replaced, and queued work is never left waiting while a slot is free and nothing is scheduled to start it.

If this breaks, a user sees an image stuck at "processing" forever, a stale result overwriting a newer one after they change options, or the same image reported twice.

Seven invariants in `model/WorkerPool.tla` state it.

- `NoDoubleDelivery`, a task reports at most one outcome.
- `NoDeliveryAfterCancel`, a cancelled or replaced task reports none.
- `RunningWithinLimit`, running tasks never exceed the limit, checked when the limit does not change at runtime.
- `ActiveRegistered`, every running task is the one the pool has recorded for its key.
- `WorkerAccounting`, the pool never believes it has fewer workers than it is using.
- `NoStrandedWork`, when work is queued and a slot is free, a worker start is already scheduled.
- `TypeOK`, a well-formedness check of the model itself.

## Run it

```sh
.claude/skills/verify-worker-pool/scripts/check.sh all
.claude/skills/verify-worker-pool/scripts/drift.sh
```

`check.sh baseline` takes under a minute and is the check to run on every relevant change. It needs Java 11 or newer. The first run downloads TLC 1.7.4 into `~/.cache/tinyimg-verify` and verifies its sha256.

`check.sh trace <cfg name in model/>` prints the full counterexample for one configuration.

`check.sh mirror Const=Value ...` reruns every baseline with model constants overridden, for example `mirror MutStartAtLimit=TRUE`. Use it to apply a code change that has a mutation switch to the model.

Read every result with the pstack `/statechart` skill. It turns a violation into its shortest path in plain words, and on a pass it draws how the pool moves between states. Use its own instructions for commands and options.

The unit tests in `src/tests/worker-pool-outcomes.test.ts` check the same behaviors on the real code with a controllable fake Comlink proxy. Run them with `bun run test`.

## Results at the sync commit

Bounds, small scope on purpose. Three task keys on two items, at most four submissions, limit of 1 or 2 (changing between 1 and 2 in one run), one warmup, `destroy` possible. The baselines also allow the same key to be submitted while queued or running, results that arrive after a cancel, and a result callback that throws.

| Run                                | Outcome               |
| ---------------------------------- | --------------------- |
| baseline, limit 2                  | holds, 373,578 states |
| baseline, limit 1                  | holds, 256,662 states |
| baseline, limit changes at runtime | holds, 788,664 states |

A pass means these properties hold for every ordering inside those bounds and under the assumptions below. It says nothing about larger queues, real timing or code outside the table.

## What the model once found

Three hazards were found by an earlier version of this model and are fixed in `worker-pool-v2.ts`. Two related gaps were fixed with them. Each old behavior is kept as a mutation switch, so the invariants guard the fix.

1. **Same key submitted twice** overwrote the `active` Map entry, so the pool ran more workers than its limit and later dropped a result. `addTask` now cancels a queued or running task with the same key first. Guarded by `MutNoSupersede`.
2. **A late result from a cancelled run was accepted** when the same key had been submitted again, because the guard looked at the task key, not the run. `runTask` now compares the run's own `active` entry. Guarded by `MutGuardByKey`.
3. **A throwing result callback reported the task twice.** `onMessage` ran inside the `try` that has the error handler. It now runs after the optimize call settles, inside its own `try` and `finally` that always frees the slot, and a throw surfaces as an unhandled rejection instead of a second report. Guarded by `MutCallbackInTry`.
4. **A worker error event left the task running forever.** `runTask` now listens for the worker's `error` event and fails the task. The model treats this like the optimize call throwing.
5. **Raising the limit did not start queued tasks** until something else finished. `setConcurrencyLimit` now pumps. Guarded by `MutNoPumpAfterSetLimit`.

## Assumptions the model makes

- **A1.** A cancelled worker is terminated, so its result usually never arrives. The model allows a late arrival anyway and the code is safe against it.
- **A2.** The pool callbacks may throw `onMessage`. `onError` and `onActiveCountChange` are assumed not to throw.
- **A3.** A worker that dies with no error event is failed by a watchdog after `WORKER_UNRESPONSIVE_TIMEOUT_MS` (the task timeout plus 30 seconds). The model treats that as `FailRunning` and does not model time.
- **A4.** The two stagger delays, `MIN_WORKER_STAGGER_MS` and `DYNAMIC_SCALE_DELAY_MS`, are one abstract "enough time has passed" flag, `canCreate`, and the real timer is `timerArmed`. Real delays never stall less than the model does.
- **A5.** Idle workers are interchangeable, and `terminate()` of a busy worker removes exactly that worker.

## What is not covered

The coordinator's scheduling in `processNextAsync` (capacity math, the `await` gaps between reading the queue and dispatching), the persist chain in `storage-sync.ts`, Legend State observer behavior, real timing, and browser differences. The pool itself was never the cause of the earlier WebKit and Firefox failures. WebKit hung because one HEIC codec that cannot initialize there gated every task, and Firefox rejected the ZIP iframe response without embedder policy headers. Both are fixed outside the pool and covered by the e2e specs.

## Code and model correspondence

Line numbers are at the sync commit, in `src/workers/worker-pool-v2.ts` unless a file is named.

| Model action or definition        | Code                                                                                                                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AddTask`, `CancelEffect`         | `addTask` L305-312, which cancels a queued or running task with the same key first. Called from `worker-coordinator.ts`                                                    |
| `PumpLoop`, `Step`, `HasCapacity` | `pump` L110-168. Loop condition L115, idle-worker reuse, stagger timer around L143, new worker below it                                                                    |
| `CancelTask`                      | `cancelTask` L314-330 with `terminateWorkerForTask` L266-277, called from `image-store.ts`                                                                                 |
| `RemoveTasksForItem`              | `removeTasksForItem` L350-352, called from `image-store.ts`                                                                                                                |
| `AbortInFlightForItem`            | `abortInFlightForItem` L287-303, called from `image-store.ts`                                                                                                              |
| `IsCurrent`, `CompleteRunning`    | `runTask` L187-264. `isCurrent` L197, the stale check L252, `cleanup` then the callback in `try` and `finally` L257-263                                                    |
| `FailRunning`                     | `runTask` catch L241, the worker `error` listener L215-220, the silent-worker watchdog L221-226, `handleError` L207                                                        |
| `CompleteThenCallbackThrows`      | `runTask` L257-263, the callback and its `finally`                                                                                                                         |
| `CompleteLate`                    | results arriving after a cancel, rejected by `isCurrent`                                                                                                                   |
| `TimerFire`                       | timer armed in `pump`                                                                                                                                                      |
| `SetLimit`                        | `setConcurrencyLimit` L354-360, which now pumps. Called from `cpu-pressure.ts`, currently disabled by `IS_OBSERVE_PRESSURE = false`                                        |
| `PrimeStart`, `PrimeDone`         | `warmup` L362-368, which now settles after every priming settles, and `primeWasmIdleWorker` L75, which fails on a worker `error` event, called from `session-bootstrap.ts` |
| `IdleExpire`                      | idle timeout in `releaseWorker` L170-185                                                                                                                                   |
| `Destroy`                         | `destroy` L332-348, called from `destroyPool` in `worker-coordinator.ts`                                                                                                   |
| Callback wiring                   | `getPool` in `worker-coordinator.ts`                                                                                                                                       |

Mutation switches in the model. Each mirrors one code change and must fail a specific invariant. `check.sh mutations` runs all eight.

| Switch                   | Code change it mirrors                                                     | Caught by                                  |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------ |
| `MutStartAtLimit`        | `this.active.size < this.maxConcurrent` becomes `<=` in `pump`             | `RunningWithinLimit`                       |
| `MutNoStaleGuard`        | remove the `isCurrent` check in `runTask`                                  | `NoDeliveryAfterCancel`                    |
| `MutGuardByKey`          | `isCurrent` compares `this.active.has(key)` instead of the run's own entry | `NoDeliveryAfterCancel`                    |
| `MutNoPumpAfterCancel`   | remove `void this.pump()` from `cancelTask` and `abortInFlightForItem`     | `NoStrandedWork`                           |
| `MutNoPumpAfterSetLimit` | remove `void this.pump()` from `setConcurrencyLimit`                       | `NoStrandedWork`                           |
| `MutReleaseTwice`        | call `releaseWorker` twice for one finished task                           | `WorkerAccounting`                         |
| `MutNoSupersede`         | remove the `cancelTask` call from `addTask`                                | `ActiveRegistered` or `RunningWithinLimit` |
| `MutCallbackInTry`       | move `callbacks.onMessage` back into the `try` that reports errors         | `NoDoubleDelivery`                         |

## When you change the covered code

Run `scripts/drift.sh`. It compares the covered files in `COVERED_FILES` with `SYNC_COMMIT` and prints the diff.

1. **No drift.** Run `check.sh baseline`. A failure is a real bug, or a model that was wrong from the start, so read the counterexample as steps in the code's words.
2. **Drift in the covered functions.** Decide whether the change alters a row of the table above. If it matches a mutation switch, run `check.sh mirror <switch>=TRUE`. Otherwise mirror it in `model/WorkerPool.tla` the same way the table does (a changed guard becomes a changed guard, a new call to `pump` becomes a new `PumpLoop` in that action), then run `check.sh all`.
3. **The baseline now fails.** First check that the model really mirrors your change. If it does and the counterexample is a legal run of the code, you found a bug. Report it with the steps. Do not weaken an invariant or a model until it passes.
4. **The change is intended and the invariant no longer applies.** Change the invariant and say why in the commit message.
5. **A new way of ending a task or calling the pool.** Add an action for it and a mutation that breaks it, and add a test to `worker-pool-outcomes.test.ts`.

Move `SYNC_COMMIT` forward only after you confirm the model describes the code at the new commit. Do not move it only to silence `drift.sh`.

A violation is a modeling error, not a code bug, when the trace uses a step the code cannot take. The usual cause is a guard in the code that the model leaves out, such as the idle-versus-new-worker choice in `pump`.

## Files

- `model/WorkerPool.tla`, the model, with no comments. The table above is the commentary.
- `model/baseline-*.cfg`, one TLC configuration per run. Each must hold.
- `scripts/check.sh`, runs the checks. `scripts/drift.sh`, reports covered-file drift.
- `SYNC_COMMIT` and `COVERED_FILES`, the coverage record `drift.sh` reads.
