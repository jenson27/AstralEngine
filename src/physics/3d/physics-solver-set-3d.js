import { PhysicsBodyType } from "../../components/physics-body-3d.js";
import { ProfileScope } from "../../diagnostics/profiling/profiler.js";
import {
    CreateContactCache,
    CreateCollisionEvents,
    CreateOverlapSnapshot,
} from "./collision/physics-contact-events-3d.js";
import { SolveContacts } from "./collision/physics-contact-solver-3d.js";
import { CreatePhysicsIslandManager3D } from "./physics-islands-3d.js";

export function CreatePhysicsSolverSet3D() {
    const islands = CreatePhysicsIslandManager3D();
    let contactCache = new Map();
    let overlapState = new Map();

    return {
        Wake(body) {
            islands.Wake(body);
        },

        RemoveBody(body) {
            islands.RemoveBody(body);
        },

        RetainBodyIds(activeIds) {
            contactCache = new Map(
                [...contactCache].filter(([key]) => {
                    const [leftId, rightId] = JSON.parse(key);
                    return activeIds.has(leftId) && activeIds.has(rightId);
                }),
            );
        },

        ProcessContacts(
            bodies,
            contacts,
            deltaTime,
            {
                profiler = null,
                metrics = null,
                solidContacts,
                solverContacts,
                skippedContacts,
            },
        ) {
            islands.Synchronize(bodies, contacts);
            solidContacts.length = 0;
            solverContacts.length = 0;
            skippedContacts.length = 0;

            for (const contact of contacts) {
                if (!contact.isTrigger) {
                    solidContacts.push(contact);
                }
            }
            for (const contact of solidContacts) {
                if (
                    contact.left.inverseMass === 0 &&
                    contact.right.inverseMass === 0
                ) {
                    skippedContacts.push(contact);
                } else {
                    solverContacts.push(contact);
                }
            }

            ProfileScope(
                profiler,
                "physics.solver",
                () => SolveContacts(solverContacts, contactCache, deltaTime),
                "physics",
            );
            ProfileScope(
                profiler,
                "physics.sleep",
                () => islands.UpdateSleeping(deltaTime),
                "physics",
            );

            if (metrics) {
                metrics["physics.sleeping.bodies"] = bodies.reduce(
                    (count, body) => count + Number(body.sleeping),
                    0,
                );
            }

            let events = [];
            ProfileScope(
                profiler,
                "physics.events",
                () => {
                    contactCache = CreateContactCache(
                        solverContacts,
                        skippedContacts,
                        contactCache,
                    );
                    const currentOverlaps = CreateOverlapSnapshot(contacts);
                    events = CreateCollisionEvents(
                        overlapState,
                        currentOverlaps,
                    );
                    overlapState = currentOverlaps;
                },
                "physics",
            );
            return events;
        },
    };
}
