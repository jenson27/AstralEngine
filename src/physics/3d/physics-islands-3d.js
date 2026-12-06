import { PhysicsBodyType } from "../../components/physics-body-3d.js";
import { Vector3 } from "../../math/vector3.js";
import { UpdateInverseMassAndInertia, WakeBody } from "./physics-body-state-3d.js";

const SLEEP_LINEAR_SPEED = 0.05;
const SLEEP_ANGULAR_SPEED = 0.05;
const SLEEP_DELAY = 0.5;

function IsIslandBody(body) {
    return body.bodyType !== PhysicsBodyType.Static;
}

function IsContactWakeSource(body) {
    if (
        body.bodyType === PhysicsBodyType.Dynamic &&
        !body.sleeping
    ) {
        return true;
    }
    return (
        body.bodyType === PhysicsBodyType.Kinematic &&
        (Vector3.Length(body.linearVelocity) > 1e-8 ||
            Vector3.Length(body.angularVelocity) > 1e-8)
    );
}

export function CreatePhysicsIslandManager3D() {
    const islandByBody = new Map();
    const islands = new Set();
    const dirtyIslands = new Set();
    const activePairsByBody = new Map();
    const pairByContactKey = new Map();
    const activePairRecords = new Set();
    const dormantPairRecords = new Set();
    let staticNeighbors = new Map();
    let currentBodies = [];
    let contactGeneration = 0;
    let splitProcessedThisStep = false;
    const sleepCandidates = [];
    const seenContactKeys = new Set();

    function AssignIslandMembers(island, members) {
        island.members = new Set();
        island.dynamicBodies.length = 0;
        island.sleepingCount = 0;
        for (const body of members) {
            island.members.add(body);
            if (body.bodyType === PhysicsBodyType.Dynamic) {
                island.dynamicBodies.push(body);
                island.sleepingCount += Number(body.sleeping);
            }
            islandByBody.set(body, island);
        }
        island.sleeping =
            island.dynamicBodies.length > 0 &&
            island.sleepingCount === island.dynamicBodies.length;
    }

    function CreateIsland(members = []) {
        const island = {
            members: new Set(),
            dynamicBodies: [],
            pairs: new Set(),
            sleepingCount: 0,
            sleeping: false,
        };
        AssignIslandMembers(island, members);
        islands.add(island);
        return island;
    }

    function GetOrCreateIsland(body) {
        return islandByBody.get(body) ?? CreateIsland([body]);
    }

    function GetPairRecord(left, right) {
        return activePairsByBody.get(left)?.get(right) ?? null;
    }

    function IndexContactKey(record, key) {
        record.contactKeys.add(key);
        pairByContactKey.set(key, record);
    }

    function GetPairRecordForContact(contact) {
        const indexedRecord = pairByContactKey.get(contact.key);
        if (indexedRecord) {
            return indexedRecord;
        }
        const record = GetPairRecord(contact.left, contact.right);
        if (record) {
            IndexContactKey(record, contact.key);
        }
        return record;
    }

    function AddPairIndex(left, right, record) {
        let recordsByNeighbor = activePairsByBody.get(left);
        if (!recordsByNeighbor) {
            recordsByNeighbor = new Map();
            activePairsByBody.set(left, recordsByNeighbor);
        }
        recordsByNeighbor.set(right, record);
    }

    function TrackPair(record, contactKey) {
        record.contactKeys = new Set();
        IndexContactKey(record, contactKey);
        AddPairIndex(record.left, record.right, record);
        AddPairIndex(record.right, record.left, record);
        activePairRecords.add(record);
        record.dormant = false;
        if (record.staticBody) {
            let neighbors = staticNeighbors.get(record.staticBody);
            if (!neighbors) {
                neighbors = new Set();
                staticNeighbors.set(record.staticBody, neighbors);
            }
            neighbors.add(record.neighbor);
            if (
                record.neighbor.bodyType === PhysicsBodyType.Dynamic &&
                record.neighbor.sleeping
            ) {
                SetPairDormant(record, true);
            }
        }
    }

    function SetPairDormant(record, dormant) {
        if (record.dormant === dormant) {
            return;
        }
        if (dormant) {
            activePairRecords.delete(record);
            dormantPairRecords.add(record);
        } else {
            dormantPairRecords.delete(record);
            activePairRecords.add(record);
        }
        record.dormant = dormant;
    }

    function SetStaticPairRecordsDormant(body, dormant) {
        for (const record of activePairsByBody.get(body)?.values() ?? []) {
            if (record.staticBody) {
                SetPairDormant(record, dormant);
            }
        }
    }

    function SetIslandPairsDormant(island, dormant) {
        for (const record of island.pairs) {
            SetPairDormant(record, dormant);
        }
        for (const body of island.dynamicBodies) {
            SetStaticPairRecordsDormant(body, dormant);
        }
    }

    function RemovePairIndex(left, right) {
        const recordsByNeighbor = activePairsByBody.get(left);
        if (!recordsByNeighbor) {
            return;
        }
        recordsByNeighbor.delete(right);
        if (recordsByNeighbor.size === 0) {
            activePairsByBody.delete(left);
        }
    }

    function RemovePairRecord(record) {
        activePairRecords.delete(record);
        dormantPairRecords.delete(record);
        for (const key of record.contactKeys) {
            if (pairByContactKey.get(key) === record) {
                pairByContactKey.delete(key);
            }
        }
        record.contactKeys.clear();
        RemovePairIndex(record.left, record.right);
        RemovePairIndex(record.right, record.left);
        record.island?.pairs.delete(record);
        record.island = null;
        if (record.staticBody) {
            const neighbors = staticNeighbors.get(record.staticBody);
            neighbors?.delete(record.neighbor);
            if (neighbors?.size === 0) {
                staticNeighbors.delete(record.staticBody);
            }
        }
    }

    function WakeIsland(island) {
        if (!island) {
            return;
        }
        island.sleeping = false;
        island.sleepingCount = 0;
        for (const body of island.dynamicBodies) {
            WakeBody(body);
        }
        SetIslandPairsDormant(island, false);
    }

    function WakeBodyOrIsland(body) {
        const island = islandByBody.get(body);
        if (island) {
            WakeIsland(island);
        } else if (body.bodyType === PhysicsBodyType.Dynamic) {
            WakeBody(body);
            SetStaticPairRecordsDormant(body, false);
        }
    }

    function WakeStaticNeighbors(body) {
        for (const neighbor of staticNeighbors.get(body) ?? []) {
            WakeBodyOrIsland(neighbor);
        }
    }

    function UpdateBodySleeping(body, deltaTime) {
        if (body.bodyType !== PhysicsBodyType.Dynamic || !body.allowSleep) {
            body.sleepTimer = 0;
            return;
        }
        if (
            Vector3.Length(body.linearVelocity) > SLEEP_LINEAR_SPEED ||
            Vector3.Length(body.angularVelocity) > SLEEP_ANGULAR_SPEED
        ) {
            body.sleepTimer = 0;
            return;
        }

        body.sleepTimer += deltaTime;
        if (body.sleepTimer < SLEEP_DELAY || body.sleeping) {
            return;
        }
        body.sleeping = true;
        body.sleepTimer = 0;
        body.linearVelocity = [0, 0, 0];
        body.angularVelocity = [0, 0, 0];
        UpdateInverseMassAndInertia(body);
        SetStaticPairRecordsDormant(body, true);
    }

    function MergeIslands(left, right) {
        if (left === right) {
            return left;
        }
        let keep = left;
        let remove = right;
        if (keep.members.size < remove.members.size) {
            [keep, remove] = [remove, keep];
        }
        const wasDirty = dirtyIslands.delete(remove);
        for (const body of remove.members) {
            keep.members.add(body);
            islandByBody.set(body, keep);
        }
        keep.dynamicBodies.push(...remove.dynamicBodies);
        for (const record of remove.pairs) {
            keep.pairs.add(record);
            record.island = keep;
        }
        keep.sleepingCount += remove.sleepingCount;
        keep.sleeping =
            keep.dynamicBodies.length > 0 &&
            keep.sleepingCount === keep.dynamicBodies.length;
        remove.members.clear();
        remove.dynamicBodies.length = 0;
        remove.pairs.clear();
        islands.delete(remove);
        if (wasDirty) {
            dirtyIslands.add(keep);
        }
        return keep;
    }

    function SplitIsland(island) {
        const adjacency = new Map(
            [...island.members].map((body) => [body, new Set()]),
        );
        for (const record of island.pairs) {
            const { left, right } = record;
            if (
                island.members.has(left) &&
                island.members.has(right)
            ) {
                adjacency.get(left).add(right);
                adjacency.get(right).add(left);
            }
        }

        const components = [];
        const visited = new Set();
        for (const body of island.members) {
            if (visited.has(body)) {
                continue;
            }
            const component = [];
            const pending = [body];
            visited.add(body);
            while (pending.length > 0) {
                const current = pending.pop();
                component.push(current);
                for (const neighbor of adjacency.get(current)) {
                    if (!visited.has(neighbor)) {
                        visited.add(neighbor);
                        pending.push(neighbor);
                    }
                }
            }
            components.push(component);
        }

        if (components.length === 1 && components[0].length > 1) {
            return [island];
        }

        const oldPairs = [...island.pairs];
        island.pairs.clear();
        for (const body of island.members) {
            islandByBody.delete(body);
        }
        const connectedComponents = components.filter(
            (component) => component.length > 1,
        );
        if (connectedComponents.length === 0) {
            islands.delete(island);
            island.members.clear();
            island.dynamicBodies.length = 0;
            island.pairs.clear();
            island.sleepingCount = 0;
            island.sleeping = false;
            return [];
        }

        AssignIslandMembers(island, connectedComponents[0]);
        const splitIslands = [island];
        for (const component of connectedComponents.slice(1)) {
            splitIslands.push(CreateIsland(component));
        }
        for (const record of oldPairs) {
            const leftIsland = islandByBody.get(record.left);
            if (leftIsland && leftIsland === islandByBody.get(record.right)) {
                record.island = leftIsland;
                leftIsland.pairs.add(record);
            } else {
                record.island = null;
            }
        }
        for (const splitIsland of splitIslands) {
            SetIslandPairsDormant(splitIsland, splitIsland.sleeping);
        }
        return splitIslands;
    }

    function ProcessOneDirtyIsland() {
        while (dirtyIslands.size > 0) {
            const iterator = dirtyIslands.values();
            const { value: island } = iterator.next();
            dirtyIslands.delete(island);
            if (!islands.has(island)) {
                continue;
            }
            SplitIsland(island);
            splitProcessedThisStep = true;
            return;
        }
    }

    function PutIslandToSleep(island) {
        for (const body of island.dynamicBodies) {
            body.sleeping = true;
            body.sleepTimer = 0;
            body.linearVelocity = [0, 0, 0];
            body.angularVelocity = [0, 0, 0];
            UpdateInverseMassAndInertia(body);
        }
        island.sleepingCount = island.dynamicBodies.length;
        island.sleeping = island.dynamicBodies.length > 0;
        SetIslandPairsDormant(island, true);
    }

    function WakeMixedIslands() {
        for (const island of islands) {
            if (
                island.sleepingCount > 0 &&
                island.sleepingCount < island.dynamicBodies.length
            ) {
                WakeIsland(island);
            }
        }
    }

    return {
        Synchronize(bodies, contacts) {
            splitProcessedThisStep = false;
            sleepCandidates.length = 0;
            seenContactKeys.clear();
            currentBodies = bodies;
            contactGeneration += 1;
            for (const contact of contacts) {
                if (contact.isTrigger || contact.left === contact.right) {
                    continue;
                }
                if (seenContactKeys.has(contact.key)) {
                    continue;
                }
                seenContactKeys.add(contact.key);
                if (
                    contact.left.sleeping &&
                    IsContactWakeSource(contact.right)
                ) {
                    WakeBodyOrIsland(contact.left);
                }
                if (
                    contact.right.sleeping &&
                    IsContactWakeSource(contact.left)
                ) {
                    WakeBodyOrIsland(contact.right);
                }
                const leftIsStatic =
                    contact.left.bodyType === PhysicsBodyType.Static;
                const rightIsStatic =
                    contact.right.bodyType === PhysicsBodyType.Static;
                if (leftIsStatic || rightIsStatic) {
                    if (leftIsStatic && rightIsStatic) {
                        continue;
                    }
                    const record = GetPairRecordForContact(contact);
                    if (record) {
                        record.seenGeneration = contactGeneration;
                    } else {
                        const staticBody = leftIsStatic
                            ? contact.left
                            : contact.right;
                        const neighbor = leftIsStatic
                            ? contact.right
                            : contact.left;
                        TrackPair({
                            left: contact.left,
                            right: contact.right,
                            staticBody,
                            neighbor,
                            seenGeneration: contactGeneration,
                        }, contact.key);
                    }
                    continue;
                }
                if (!IsIslandBody(contact.left) || !IsIslandBody(contact.right)) {
                    continue;
                }
                const existingPair = GetPairRecordForContact(contact);
                if (existingPair) {
                    existingPair.seenGeneration = contactGeneration;
                    continue;
                }
                const record = {
                    left: contact.left,
                    right: contact.right,
                    staticBody: null,
                    neighbor: null,
                    seenGeneration: contactGeneration,
                    island: null,
                    dormant: false,
                };
                TrackPair(record, contact.key);
                const island = MergeIslands(
                    GetOrCreateIsland(contact.left),
                    GetOrCreateIsland(contact.right),
                );
                record.island = island;
                island.pairs.add(record);
                if (
                    IsContactWakeSource(contact.left) ||
                    IsContactWakeSource(contact.right)
                ) {
                    WakeIsland(island);
                } else if (island.sleeping) {
                    SetIslandPairsDormant(island, true);
                }
            }

            for (const record of activePairRecords) {
                if (record.seenGeneration === contactGeneration) {
                    continue;
                }
                if (!record.staticBody) {
                    const island =
                        islandByBody.get(record.left) ??
                        islandByBody.get(record.right);
                    if (island) {
                        dirtyIslands.add(island);
                    }
                }
                RemovePairRecord(record);
            }
            ProcessOneDirtyIsland();
            WakeMixedIslands();
        },

        Wake(body) {
            if (body.bodyType === PhysicsBodyType.Static) {
                WakeStaticNeighbors(body);
                return;
            }
            WakeBodyOrIsland(body);
        },

        UpdateSleeping(deltaTime) {
            sleepCandidates.length = 0;
            for (const island of islands) {
                const dynamicBodies = island.dynamicBodies;
                if (dynamicBodies.length === 0 || island.sleeping) {
                    continue;
                }
                if (
                    island.sleepingCount > 0 &&
                    island.sleepingCount < dynamicBodies.length
                ) {
                    WakeIsland(island);
                    continue;
                }

                let canSleep = true;
                for (const body of dynamicBodies) {
                    if (!body.allowSleep) {
                        body.sleepTimer = 0;
                        WakeIsland(island);
                        canSleep = false;
                        break;
                    }
                    if (
                        Vector3.Length(body.linearVelocity) > SLEEP_LINEAR_SPEED ||
                        Vector3.Length(body.angularVelocity) > SLEEP_ANGULAR_SPEED
                    ) {
                        body.sleepTimer = 0;
                        canSleep = false;
                        continue;
                    }
                    body.sleepTimer += deltaTime;
                    if (body.sleepTimer < SLEEP_DELAY) {
                        canSleep = false;
                    }
                }
                if (!canSleep) {
                    continue;
                }
                sleepCandidates.push(island);
            }

            if (sleepCandidates.length > 0) {
                if (!splitProcessedThisStep) {
                    sleepCandidates.splice(
                        0,
                        1,
                        ...SplitIsland(sleepCandidates[0]),
                    );
                    splitProcessedThisStep = true;
                }
                for (const island of sleepCandidates) {
                    PutIslandToSleep(island);
                }
            }
            for (const body of currentBodies) {
                if (
                    body.bodyType === PhysicsBodyType.Dynamic &&
                    !islandByBody.has(body)
                ) {
                    UpdateBodySleeping(body, deltaTime);
                }
            }
        },

        RemoveBody(body) {
            const island = islandByBody.get(body);
            if (body.bodyType === PhysicsBodyType.Static) {
                WakeStaticNeighbors(body);
            } else if (island) {
                WakeIsland(island);
            }
            const recordsByNeighbor = activePairsByBody.get(body);
            if (recordsByNeighbor) {
                for (const record of [...recordsByNeighbor.values()]) {
                    if (!record.staticBody) {
                        const connectedIsland =
                            islandByBody.get(record.left) ??
                            islandByBody.get(record.right);
                        if (connectedIsland) {
                            dirtyIslands.add(connectedIsland);
                        }
                    }
                    RemovePairRecord(record);
                }
            }
            if (!island) {
                return;
            }
            island.members.delete(body);
            const dynamicIndex = island.dynamicBodies.indexOf(body);
            if (dynamicIndex >= 0) {
                island.dynamicBodies.splice(dynamicIndex, 1);
            }
            islandByBody.delete(body);
            if (island.members.size === 0) {
                islands.delete(island);
                dirtyIslands.delete(island);
            }
        },
    };
}
