// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { TimeToSleep2D } from "../physics-constants-2d.js";

const KINEMATIC_WAKE_THRESHOLD_2D = 1e-8;

// Returned body lists are reused. Consume each result before the next manager call.
export function CreateIslandManager2D() {
    const _knownBodies = [];
    const _bodyNodes = new Map();
    const _awakeBodies = [];
    const _parents = [];
    const _ranks = [];
    const _rootCanSleep = [];
    const _rootMinSleepTime = [];
    const _rootMembers = [];
    const _rootProcessed = [];
    const _memberListPool = [];
    const _resultBodies = [];
    let _memberListCount = 0;
    let _nextSleepGroupId = 0;

    function FindRoot(index) {
        while (_parents[index] !== index) {
            _parents[index] = _parents[_parents[index]];
            index = _parents[index];
        }
        return index;
    }

    function UnionBodies(bodyA, bodyB) {
        const nodeA = _bodyNodes.get(bodyA);
        const nodeB = _bodyNodes.get(bodyB);
        if (nodeA === undefined || nodeB === undefined) {
            return;
        }

        const indexA = nodeA.index;
        const indexB = nodeB.index;
        if (indexA < 0 || indexB < 0) {
            return;
        }

        let rootA = FindRoot(indexA);
        let rootB = FindRoot(indexB);
        if (rootA === rootB) {
            return;
        }

        if (_ranks[rootA] < _ranks[rootB]) {
            const temp = rootA;
            rootA = rootB;
            rootB = temp;
        }
        _parents[rootB] = rootA;
        if (_ranks[rootA] === _ranks[rootB]) {
            _ranks[rootA] += 1;
        }
    }

    function ResetIslandScratch() {
        for (const members of _memberListPool) {
            members.length = 0;
        }
        _memberListCount = 0;
        _rootCanSleep.length = 0;
        _rootMinSleepTime.length = 0;
        _rootMembers.length = 0;
        _rootProcessed.length = 0;
    }

    function BuildAwakeIslands(bodies, contacts) {
        _awakeBodies.length = 0;
        _parents.length = 0;
        _ranks.length = 0;
        ResetIslandScratch();

        for (const body of _knownBodies) {
            _bodyNodes.get(body).index = -1;
        }

        for (const body of bodies) {
            let node = _bodyNodes.get(body);
            if (node === undefined) {
                node = { index: -1 };
                _bodyNodes.set(body, node);
                _knownBodies.push(body);
            }
            if (body.bodyType !== "dynamic" || !body.isAwake || node.index >= 0) {
                continue;
            }

            const index = _awakeBodies.length;
            _awakeBodies.push(body);
            node.index = index;
            _parents.push(index);
            _ranks.push(0);
        }

        for (const contact of contacts) {
            if (!contact.touching || contact.isTrigger) {
                continue;
            }
            UnionBodies(contact.bodyA, contact.bodyB);
        }

        for (let index = 0; index < _awakeBodies.length; index += 1) {
            const root = FindRoot(index);
            let members = _rootMembers[root];
            if (members === undefined) {
                members = _memberListPool[_memberListCount];
                if (members === undefined) {
                    members = [];
                    _memberListPool.push(members);
                }
                _memberListCount += 1;
                _rootMembers[root] = members;
                _rootCanSleep[root] = true;
                _rootMinSleepTime[root] = Infinity;
                _rootProcessed[root] = false;
            }

            const body = _awakeBodies[index];
            members.push(body);
            _rootCanSleep[root] =
                _rootCanSleep[root] && body.allowSleep;
            _rootMinSleepTime[root] = Math.min(
                _rootMinSleepTime[root],
                body.sleepTime,
            );
        }
    }

    function WakeBodyState(body, resultBodies) {
        const wasAwake = body.isAwake;
        body.isAwake = true;
        body.sleepTime = 0;
        body.sleepGroupId = -1;
        if (!wasAwake && resultBodies) {
            resultBodies.push(body);
        }
    }

    function WakeSleepGroup(groupId, resultBodies) {
        let foundGroup = false;
        for (const body of _knownBodies) {
            if (body.sleepGroupId !== groupId) {
                continue;
            }
            WakeBodyState(body, resultBodies);
            foundGroup = true;
        }
        return foundGroup;
    }

    function WakeBodyInternal(body, resultBodies) {
        if (body.bodyType !== "dynamic") {
            return;
        }
        if (
            body.sleepGroupId !== -1 &&
            WakeSleepGroup(body.sleepGroupId, resultBodies)
        ) {
            return;
        }
        WakeBodyState(body, resultBodies);
    }

    function IsContactWakeSource(body) {
        if (body.bodyType === "dynamic") {
            return body.isAwake;
        }
        return (
            body.bodyType === "kinematic" &&
            (Math.hypot(body.linearVelocity.x, body.linearVelocity.y) >
                KINEMATIC_WAKE_THRESHOLD_2D ||
                Math.abs(body.angularVelocity) >
                    KINEMATIC_WAKE_THRESHOLD_2D)
        );
    }

    function ClearScratchBodies() {
        _awakeBodies.length = 0;
        _parents.length = 0;
        _ranks.length = 0;
        ResetIslandScratch();
    }

    return {
        WakeTouching(contacts) {
            _resultBodies.length = 0;

            for (const contact of contacts) {
                if (!contact.touching || contact.isTrigger) {
                    continue;
                }

                const bodyAIsWakeSource = IsContactWakeSource(contact.bodyA);
                const bodyBIsWakeSource = IsContactWakeSource(contact.bodyB);
                if (
                    bodyBIsWakeSource &&
                    contact.bodyA.bodyType === "dynamic" &&
                    !contact.bodyA.isAwake
                ) {
                    WakeBodyInternal(contact.bodyA, _resultBodies);
                }
                if (
                    bodyAIsWakeSource &&
                    contact.bodyB.bodyType === "dynamic" &&
                    !contact.bodyB.isAwake
                ) {
                    WakeBodyInternal(contact.bodyB, _resultBodies);
                }
            }

            return _resultBodies;
        },

        UpdateSleep(bodies, contacts, settings) {
            _resultBodies.length = 0;
            if (settings.enableSleep === false) {
                return _resultBodies;
            }

            BuildAwakeIslands(bodies, contacts);

            for (let index = 0; index < _awakeBodies.length; index += 1) {
                const root = FindRoot(index);
                if (_rootProcessed[root]) {
                    continue;
                }
                _rootProcessed[root] = true;

                if (
                    !_rootCanSleep[root] ||
                    _rootMinSleepTime[root] < TimeToSleep2D
                ) {
                    continue;
                }

                const groupId = _nextSleepGroupId;
                _nextSleepGroupId += 1;
                const members = _rootMembers[root];

                for (const body of members) {
                    body.isAwake = false;
                    body.sleepGroupId = groupId;
                    body.linearVelocity.x = 0;
                    body.linearVelocity.y = 0;
                    body.angularVelocity = 0;
                    _resultBodies.push(body);
                }
            }

            return _resultBodies;
        },

        WakeBody(body) {
            _resultBodies.length = 0;
            WakeBodyInternal(body, _resultBodies);
            return _resultBodies;
        },

        RemoveBody(body) {
            _resultBodies.length = 0;
            WakeBodyInternal(body, null);
            const bodyIndex = _knownBodies.indexOf(body);
            if (bodyIndex >= 0) {
                _knownBodies.splice(bodyIndex, 1);
                _bodyNodes.delete(body);
            }
            ClearScratchBodies();
        },
    };
}
