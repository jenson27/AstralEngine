// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

/** B2_PI from include/box2d/math_types.h. */
export const Pi2D = 3.14159265359;

/** B2_LINEAR_SLOP from include/box2d/constants.h, with one length unit per meter. */
export const LinearSlop2D = 0.005;

/** B2_SPECULATIVE_DISTANCE from include/box2d/constants.h. */
export const SpeculativeDistance2D = 4 * LinearSlop2D;

/** B2_AABB_MARGIN_FRACTION from include/box2d/constants.h. */
export const AabbMarginFraction2D = 0.125;

/** B2_MAX_AABB_MARGIN from include/box2d/constants.h, with one length unit per meter. */
export const MaxAabbMargin2D = 0.05;

/** B2_POLYGON_RADIUS legacy convention: twice B2_LINEAR_SLOP. Box2D v3.2.0 takes this radius as shape input and defines no named constant. */
export const PolygonRadius2D = 2 * LinearSlop2D;

/** B2_MAX_POLYGON_VERTICES from include/box2d/collision.h. */
export const MaxPolygonVertices2D = 8;

/** b2Manifold.points[2] from include/box2d/collision.h (two points are possible in 2D). */
export const MaxManifoldPoints2D = 2;

/** b2SimplexCache.indexA[3] and indexB[3] from include/box2d/collision.h. */
export const MaxSimplexVertices2D = 3;

/** The 2D filter contract uses 32 layer bits. */
export const PhysicsLayerCount2D = 32;

/** B2_TIME_TO_SLEEP from include/box2d/constants.h. */
export const TimeToSleep2D = 0.5;

/** b2DefaultBodyDef.sleepThreshold from src/types.c. */
export const SleepThreshold2D = 0.05;

/** B2_MAX_ROTATION from include/box2d/constants.h. */
export const MaxRotation2D = 0.25 * Pi2D;

/** B2_HUGE from include/box2d/constants.h for single precision and one length unit per meter. */
export const Huge2D = 100000;

/** B2_CONTACT_RECYCLE_DISTANCE from include/box2d/constants.h. */
export const ContactRecycleDistance2D = 10 * LinearSlop2D;

/** B2_CONTACT_RECYCLE_COS_ANGLE from include/box2d/constants.h. */
export const ContactRecycleCosAngle2D = 0.98;

/** B2_MAX_RESTITUTION_ITERATIONS from include/box2d/constants.h. */
export const MaxRestitutionIterations2D = 63;

/** B2_MAX_CONTINUOUS_SENSOR_HITS from src/solver.c. */
export const MaxContinuousSensorHits2D = 8;

/** B2_CORE_FRACTION from src/solver.c. */
export const CoreFraction2D = 0.25;

/** ITERATIONS from src/solver.c, used for solver tests. */
export const SolverIterations2D = 1;

/** RELAX_ITERATIONS from src/solver.c, used for solver tests. */
export const SolverRelaxIterations2D = 1;

/** b2DefaultShapeDef.material.friction from src/types.c. */
export const DefaultFriction2D = 0.6;
