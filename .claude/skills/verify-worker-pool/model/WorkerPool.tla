---------------------------- MODULE WorkerPool ----------------------------
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    InitLimit,
    MaxLimit,
    MinConcurrent,
    MaxAdds,
    MaxWarmups,
    ChangeLimit,
    LateResultsPossible,
    WithDestroy,
    CallbackMayThrow,
    MutStartAtLimit,
    MutNoStaleGuard,
    MutGuardByKey,
    MutNoPumpAfterCancel,
    MutNoPumpAfterSetLimit,
    MutReleaseTwice,
    MutNoSupersede,
    MutCallbackInTry

VARIABLES
    pending,
    active,
    running,
    lateRunning,
    keyOf,
    cancelled,
    delivered,
    idle,
    workers,
    primed,
    canCreate,
    timerArmed,
    limit,
    warmupsLeft,
    destroyed

vars == <<pending, active, running, lateRunning, keyOf, cancelled, delivered,
          idle, workers, primed, canCreate, timerArmed, limit, warmupsLeft, destroyed>>

Keys == {"k1", "k2", "k3"}
ItemOf == [k \in Keys |-> IF k = "k3" THEN "i2" ELSE "i1"]
Items == {ItemOf[k] : k \in Keys}
Ids == 1..MaxAdds

MinOf(l) == IF l = 1 THEN 0 ELSE IF MinConcurrent >= l THEN l - 1 ELSE MinConcurrent

ActiveCount(a) == Cardinality({k \in Keys : a[k] # 0})
PendingIds == {pending[i] : i \in 1..Len(pending)}
QueuedWithKey(k) == {pending[i] : i \in {j \in 1..Len(pending) : keyOf[pending[j]] = k}}
QueuedForItem(it) == {pending[i] : i \in {j \in 1..Len(pending) : ItemOf[keyOf[pending[j]]] = it}}
OneOrNone(a) == IF a # 0 THEN {a} ELSE {}

IsCurrent(n, k) ==
    IF MutNoStaleGuard THEN TRUE
    ELSE IF MutGuardByKey THEN active[k] # 0
    ELSE active[k] = n

CancelEffect(S, k, kof) ==
    LET a == S.active[k]
        Keep(id) == kof[id] # k
    IN [S EXCEPT !.pending = SelectSeq(@, Keep),
                 !.active[k] = 0,
                 !.running = @ \ OneOrNone(a),
                 !.workers = IF a # 0 THEN @ - 1 ELSE @]

Cur == [pending |-> pending, active |-> active, running |-> running,
        idle |-> idle, workers |-> workers, canCreate |-> canCreate,
        timerArmed |-> timerArmed, stop |-> FALSE]

Commit(S) ==
    /\ pending' = S.pending
    /\ active' = S.active
    /\ running' = S.running
    /\ idle' = S.idle
    /\ workers' = S.workers
    /\ canCreate' = S.canCreate
    /\ timerArmed' = S.timerArmed

HasCapacity(S, lim) ==
    IF MutStartAtLimit THEN ActiveCount(S.active) <= lim ELSE ActiveCount(S.active) < lim

Start(S, kof, ni, nw, nc) ==
    LET id == Head(S.pending) IN
    [S EXCEPT !.pending = Tail(S.pending),
              !.active[kof[id]] = id,
              !.running = @ \cup {id},
              !.idle = ni,
              !.workers = nw,
              !.canCreate = nc]

Step(S, lim, kof) ==
    IF S.idle > 0
    THEN Start(S, kof, S.idle - 1, S.workers, S.canCreate)
    ELSE IF S.workers < lim /\ ~S.canCreate
         THEN [S EXCEPT !.timerArmed = TRUE, !.stop = TRUE]
         ELSE Start(S, kof, S.idle, S.workers + 1, FALSE)

RECURSIVE PumpLoop(_, _, _)
PumpLoop(S, lim, kof) ==
    IF ~S.stop /\ S.pending # <<>> /\ HasCapacity(S, lim)
    THEN PumpLoop(Step(S, lim, kof), lim, kof)
    ELSE S

Init ==
    /\ pending = <<>>
    /\ active = [k \in Keys |-> 0]
    /\ running = {}
    /\ lateRunning = {}
    /\ keyOf = <<>>
    /\ cancelled = {}
    /\ delivered = [i \in Ids |-> 0]
    /\ idle = 0
    /\ workers = 0
    /\ primed = 0
    /\ canCreate = FALSE
    /\ timerArmed = FALSE
    /\ limit = InitLimit
    /\ warmupsLeft = MaxWarmups
    /\ destroyed = FALSE

AddTask ==
    /\ ~destroyed
    /\ Len(keyOf) < MaxAdds
    /\ \E k \in Keys :
        LET kof == Append(keyOf, k)
            id == Len(kof)
            isDuplicate == active[k] # 0 \/ QueuedWithKey(k) # {}
            supersede == isDuplicate /\ ~MutNoSupersede
            gone == QueuedWithKey(k) \cup OneOrNone(active[k])
            S1 == IF supersede THEN PumpLoop(CancelEffect(Cur, k, keyOf), limit, keyOf) ELSE Cur
            S2 == PumpLoop([S1 EXCEPT !.pending = Append(@, id)], limit, kof)
        IN /\ keyOf' = kof
           /\ cancelled' = IF supersede THEN cancelled \cup gone ELSE cancelled
           /\ lateRunning' = IF supersede /\ LateResultsPossible
                              THEN lateRunning \cup OneOrNone(active[k])
                              ELSE lateRunning
           /\ Commit(S2)
    /\ UNCHANGED <<delivered, limit, primed, warmupsLeft, destroyed>>

CancelTask ==
    /\ ~destroyed
    /\ \E k \in Keys :
        LET Keep(id) == keyOf[id] # k
            a == active[k]
            gone == QueuedWithKey(k) \cup OneOrNone(a)
            S1 == [Cur EXCEPT !.pending = SelectSeq(@, Keep),
                              !.active[k] = 0,
                              !.running = @ \ OneOrNone(a),
                              !.workers = IF a # 0 THEN @ - 1 ELSE @]
        IN /\ gone # {}
           /\ cancelled' = cancelled \cup gone
           /\ lateRunning' = IF LateResultsPossible THEN lateRunning \cup OneOrNone(a) ELSE lateRunning
           /\ IF MutNoPumpAfterCancel THEN Commit(S1) ELSE Commit(PumpLoop(S1, limit, keyOf))
    /\ UNCHANGED <<keyOf, delivered, limit, primed, warmupsLeft, destroyed>>

RemoveTasksForItem ==
    /\ ~destroyed
    /\ \E it \in Items :
        LET Keep(id) == ItemOf[keyOf[id]] # it
            gone == QueuedForItem(it)
        IN /\ gone # {}
           /\ pending' = SelectSeq(pending, Keep)
           /\ cancelled' = cancelled \cup gone
    /\ UNCHANGED <<active, running, lateRunning, keyOf, delivered, idle, workers,
                   primed, canCreate, timerArmed, limit, warmupsLeft, destroyed>>

AbortInFlightForItem ==
    /\ ~destroyed
    /\ \E it \in Items :
        LET Keep(id) == ItemOf[keyOf[id]] # it
            hit == {k \in Keys : ItemOf[k] = it /\ active[k] # 0}
            killed == {active[k] : k \in hit}
            S1 == [Cur EXCEPT !.pending = SelectSeq(@, Keep),
                              !.active = [k \in Keys |-> IF k \in hit THEN 0 ELSE active[k]],
                              !.running = @ \ killed,
                              !.workers = @ - Cardinality(hit)]
        IN /\ QueuedForItem(it) \cup killed # {}
           /\ cancelled' = cancelled \cup QueuedForItem(it) \cup killed
           /\ lateRunning' = IF LateResultsPossible THEN lateRunning \cup killed ELSE lateRunning
           /\ IF MutNoPumpAfterCancel THEN Commit(S1) ELSE Commit(PumpLoop(S1, limit, keyOf))
    /\ UNCHANGED <<keyOf, delivered, limit, primed, warmupsLeft, destroyed>>

CompleteRunning ==
    /\ ~destroyed
    /\ \E n \in running :
        LET k == keyOf[n] IN
        IF IsCurrent(n, k)
        THEN /\ delivered' = [delivered EXCEPT ![n] = @ + 1]
             /\ Commit(PumpLoop([Cur EXCEPT !.running = @ \ {n},
                                            !.active[k] = 0,
                                            !.idle = @ + (IF MutReleaseTwice THEN 2 ELSE 1)], limit, keyOf))
        ELSE /\ delivered' = delivered
             /\ Commit([Cur EXCEPT !.running = @ \ {n}, !.idle = @ + 1])
    /\ UNCHANGED <<lateRunning, keyOf, cancelled, limit, primed, warmupsLeft, destroyed>>

CompleteThenCallbackThrows ==
    /\ ~destroyed
    /\ CallbackMayThrow
    /\ \E n \in running :
        LET k == keyOf[n] IN
        /\ IsCurrent(n, k)
        /\ delivered' = [delivered EXCEPT ![n] = @ + (IF MutCallbackInTry THEN 2 ELSE 1)]
        /\ Commit(PumpLoop([Cur EXCEPT !.running = @ \ {n},
                                       !.active[k] = 0,
                                       !.workers = IF MutCallbackInTry THEN @ - 1 ELSE @,
                                       !.idle = IF MutCallbackInTry THEN @ ELSE @ + 1], limit, keyOf))
    /\ UNCHANGED <<lateRunning, keyOf, cancelled, limit, primed, warmupsLeft, destroyed>>

FailRunning ==
    /\ ~destroyed
    /\ \E n \in running :
        LET k == keyOf[n] IN
        IF IsCurrent(n, k)
        THEN /\ delivered' = [delivered EXCEPT ![n] = @ + 1]
             /\ Commit(PumpLoop([Cur EXCEPT !.running = @ \ {n},
                                            !.active[k] = 0,
                                            !.workers = @ - 1], limit, keyOf))
        ELSE /\ delivered' = delivered
             /\ Commit([Cur EXCEPT !.running = @ \ {n}])
    /\ UNCHANGED <<lateRunning, keyOf, cancelled, limit, primed, warmupsLeft, destroyed>>

CompleteLate ==
    /\ ~destroyed
    /\ \E n \in lateRunning :
        LET k == keyOf[n] IN
        /\ lateRunning' = lateRunning \ {n}
        /\ IF IsCurrent(n, k)
           THEN /\ delivered' = [delivered EXCEPT ![n] = @ + 1]
                /\ Commit(PumpLoop([Cur EXCEPT !.active[k] = 0], limit, keyOf))
           ELSE /\ delivered' = delivered
                /\ UNCHANGED <<pending, active, running, idle, workers, canCreate, timerArmed>>
    /\ UNCHANGED <<keyOf, cancelled, limit, primed, warmupsLeft, destroyed>>

TimerFire ==
    /\ ~destroyed
    /\ timerArmed
    /\ Commit(PumpLoop([Cur EXCEPT !.timerArmed = FALSE, !.canCreate = TRUE], limit, keyOf))
    /\ UNCHANGED <<lateRunning, keyOf, cancelled, delivered, limit, primed, warmupsLeft, destroyed>>

Tick ==
    /\ ~destroyed
    /\ ~canCreate
    /\ canCreate' = TRUE
    /\ UNCHANGED <<pending, active, running, lateRunning, keyOf, cancelled, delivered,
                   idle, workers, primed, timerArmed, limit, warmupsLeft, destroyed>>

SetLimit ==
    /\ ChangeLimit
    /\ ~destroyed
    /\ \E l \in 1..MaxLimit :
        /\ l # limit
        /\ limit' = l
        /\ IF MutNoPumpAfterSetLimit
           THEN UNCHANGED <<pending, active, running, idle, workers, canCreate, timerArmed>>
           ELSE Commit(PumpLoop(Cur, l, keyOf))
    /\ UNCHANGED <<lateRunning, keyOf, cancelled, delivered, primed, warmupsLeft, destroyed>>

PrimeStart ==
    /\ ~destroyed
    /\ warmupsLeft > 0
    /\ warmupsLeft' = warmupsLeft - 1
    /\ workers' = workers + 1
    /\ primed' = primed + 1
    /\ canCreate' = FALSE
    /\ UNCHANGED <<pending, active, running, lateRunning, keyOf, cancelled, delivered,
                   idle, timerArmed, limit, destroyed>>

PrimeDone ==
    /\ ~destroyed
    /\ primed > 0
    /\ primed' = primed - 1
    /\ idle' = idle + 1
    /\ UNCHANGED <<pending, active, running, lateRunning, keyOf, cancelled, delivered,
                   workers, canCreate, timerArmed, limit, warmupsLeft, destroyed>>

IdleExpire ==
    /\ ~destroyed
    /\ idle > 0
    /\ idle' = idle - 1
    /\ workers' = workers - 1
    /\ UNCHANGED <<pending, active, running, lateRunning, keyOf, cancelled, delivered,
                   primed, canCreate, timerArmed, limit, warmupsLeft, destroyed>>

Destroy ==
    /\ WithDestroy
    /\ ~destroyed
    /\ destroyed' = TRUE
    /\ cancelled' = cancelled \cup PendingIds \cup running
    /\ pending' = <<>>
    /\ active' = [k \in Keys |-> 0]
    /\ running' = {}
    /\ lateRunning' = {}
    /\ idle' = 0
    /\ workers' = 0
    /\ primed' = 0
    /\ timerArmed' = FALSE
    /\ UNCHANGED <<keyOf, delivered, canCreate, limit, warmupsLeft>>

Settled == UNCHANGED vars

Next ==
    \/ AddTask
    \/ CancelTask
    \/ RemoveTasksForItem
    \/ AbortInFlightForItem
    \/ CompleteRunning
    \/ CompleteThenCallbackThrows
    \/ FailRunning
    \/ CompleteLate
    \/ TimerFire
    \/ Tick
    \/ SetLimit
    \/ PrimeStart
    \/ PrimeDone
    \/ IdleExpire
    \/ Destroy
    \/ Settled

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ pending \in Seq(Ids)
    /\ active \in [Keys -> 0..MaxAdds]
    /\ running \subseteq Ids
    /\ lateRunning \subseteq Ids
    /\ cancelled \subseteq Ids
    /\ delivered \in [Ids -> 0..2]
    /\ idle \in Nat /\ workers \in Nat /\ primed \in Nat
    /\ limit \in 1..MaxLimit

NoDoubleDelivery == \A n \in Ids : delivered[n] <= 1

NoDeliveryAfterCancel == \A n \in cancelled : delivered[n] = 0

RunningWithinLimit == ChangeLimit \/ Cardinality(running) <= limit

ActiveRegistered == running = {active[k] : k \in {j \in Keys : active[j] # 0}}

WorkerAccounting == workers >= idle + primed + Cardinality(running)

NoStrandedWork ==
    (~destroyed /\ pending # <<>> /\ ActiveCount(active) < limit) => timerArmed

=============================================================================
