# Math Utilities

## Purpose

The math module provides vector, matrix, quaternion, ray, and bounds classes, plus vector-input validation, for transforms, cameras, graphics, and physics. Runtime code holds these class objects; scene JSON, cooked collider files, and GPU buffers keep plain numbers, and conversion happens at a few named seams. The module does not own scene transform or camera state; the `Transform` component and camera systems own that state, while the renderer consumes the resulting matrices. See [Transform](../components/TRANSFORM_README.md) and [Camera](../components/graphics/CAMERA_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `Vector2` / `Vector3` | Store `x`, `y` (and `z`) and provide vector arithmetic |
| `Ray3` / `ClosestParameterToLine()` | Store a ray and return the parameter of the nearest point on a line |
| `Vector3.UnitX` / `UnitY` / `UnitZ` | Shared frozen unit axes; write into a copy instead |
| `Vector3.FromArray()` / `ToArray()` / `toJSON()` | Convert between vectors and plain arrays |
| `ReadVector3Array()` | Validate vector input and return a plain-array copy for JSON output |
| `Set()` / `CopyFrom()` / `Clone()` | Write values in place, copy another value in, or return a copy |
| `GetAxis()` / `SetAxis()` | Read or write one axis by index `0`, `1`, or `2` |
| `Add()` / `Subtract()` / `Scale()` / `Lerp()` | Return a new vector from vector arithmetic |
| `Dot()` / `Cross()` | Return the dot product, or the cross product (`Vector2.Cross()` returns a scalar) |
| `LengthSquared()` / `Length()` | Return the squared or regular length |
| `Normalize()` | Returns a unit vector or a copy of the fallback for a near-zero vector |
| `WriteTo(target, offset)` | Writes the values into an array or typed array, such as a GPU buffer |
| `Quaternion` | Stores `x`, `y`, `z`, `w` rotations; the constructor gives the identity rotation |
| `Quaternion.FromEuler()` / `ToEuler()` | Convert between Euler angles and quaternion rotation |
| `Quaternion.FromAxisAngle()` / `Quaternion.FromAxisAngleInto()` | Build a quaternion from a unit axis and a radian angle |
| `Quaternion.Normalize()` / `Multiply()` / `Conjugate()` | Normalize, compose and normalize, or conjugate a rotation |
| `Quaternion.Rotate()` / `InverseRotate()` | Rotate a vector by the quaternion or its inverse |
| `Quaternion.Integrate()` / `Quaternion.AngularVelocity()` | Advance a rotation by angular velocity, or derive angular velocity from two rotations |
| `Quaternion.Axes()` / `Slerp()` | Return the three rotated basis axes, or interpolate between rotations |
| `Matrix2` / `Matrix3` | Store 2 by 2 or 3 by 3 matrices in an `elements` number array |
| `Matrix2.Determinant()` / `Invert()` / `TransformVector()` | Return a determinant, an inverse, or a transformed vector |
| `Matrix3.Zero()` / `FromQuaternion()` / `Transpose()` | Create a zero or rotation matrix, or transpose a matrix |
| `Matrix3.RotateInertiaTensor()` | Rotates an inertia tensor by a quaternion |
| `Matrix4` | Stores a 4 by 4 matrix in an `elements` `Float32Array` |
| `Matrix4.FromTRS()` / `FromQuaternionTRS()` | Build a transform matrix from position, rotation, and scale |
| `Matrix4.ViewFromTransform()` / `ViewFromWorld()` | Build a camera view matrix from a transform or a world matrix |
| `Matrix4.Perspective()` / `Orthographic()` | Build perspective or orthographic projection matrices |
| `Matrix4.TransformPoint()` / `TransformPointInto()` | Apply an affine transform to a point, including translation, without a perspective divide |
| `Matrix4.InvertAffineInto()` | Write the inverse of an affine matrix or return `null` when its determinant is zero or non-finite |
| `Matrix4.NormalFromWorld()` | Builds a normal matrix from a world matrix |
| `Matrix4.TransformDirection()` / `TransformDirectionInto()` | Multiply a direction by the upper 3 × 3, ignore translation, and return or write a `Vector3` |
| `Multiply()` on each matrix class | Returns `this × right` |
| `Identity()` / `FromArray()` on each matrix class | Create an identity matrix or copy values from an array |
| `Bounds3.FromPoints()` / `Union()` | Create bounds from points or combine two bounds |
| `Bounds3.Overlaps()` / `GetCorners()` | Test bounds overlap or return the eight corners |
| `Bounds3.Transform()` | Transform all eight corners and return the enclosing axis-aligned bounds |
| `Ray3.IntersectBounds()` / `IntersectTriangle()` | Return a forward ray hit parameter or `null` for a miss |
| `ReadVector3()` | Validates an array or `Vector3` and returns a new `Vector3` |
| `ReadColor3()` / `ReadVector4()` | Validate a three-value or four-value array and return an array copy |
| `ToEulerNearInto()` | Write equivalent Euler angles nearest to a reference into a reusable output vector |
| `RemoveFloatNoise(value)` | Round a numeric value to 12 significant digits |
| `SnapToStep(value, step)` | Round to the nearest multiple of a positive finite step and remove floating-point noise with 12 significant digits; throw `RangeError` when the step or value is invalid |

## Data layout

- `Vector2` - fields `x`, `y`
- `Vector3` - fields `x`, `y`, `z`
- `Quaternion` - fields `x`, `y`, `z`, `w`
- `Matrix2` - `elements`, a plain array of 4 numbers
- `Matrix3` - `elements`, a plain array of 9 numbers with 64-bit precision
- `Matrix4` - `elements`, a `Float32Array` of 16 numbers, the same format that the GPU reads
- All matrices use column-major order
- Constructors give zero vectors, the identity rotation, and identity matrices; `Matrix3.Zero()` gives a zero matrix
- `Bounds3` values are plain objects: `{ minimum: Vector3, maximum: Vector3 }`
- Euler angles are a `Vector3` in radians

## Method forms and output objects

- `a.Op(args)` returns a new object and does not change its inputs
- `a.OpInto(args, out)` writes the result into `out` and returns `out`; callers reuse `out` to avoid allocations
- Every `Into` method takes `out` before optional arguments, for example `NormalizeInto(out, fallback)`
- Static factories follow the same rule, for example `Matrix4.FromTRS()` and `Matrix4.FromTRSInto(..., out)`
- Static factories without `Into` take no output argument; an extra argument is ignored without an error
- `out` may be one of the inputs for every `Into` method except `Matrix4.InvertAffineInto()`, `Matrix4.NormalFromWorldInto()`, and `Matrix4.ViewFromWorldInto()`, which throw `TypeError` when `out` is the matrix input
- Methods reuse private module-level work objects; no method returns one of them

## Array seams

- Scene JSON, cooked collider files, and GLB data keep plain arrays; colors (light color, sprite tint, material base color) stay plain arrays at runtime
- `ReadVector3()` turns JSON arrays into `Vector3` values at public inputs; component deserializers, `Scene.SetTransform()`, and physics commands and queries use it
- Serializers write arrays with `ReadVector3Array()`; `JSON.stringify()` also writes arrays through `toJSON()`
- `WriteTo()` copies values into GPU buffers; for `Matrix4` it is one typed-array copy
- Index access such as `v[0]` returns `undefined`; use named fields or `elements`.
- Math objects are not iterable, so spread, destructuring, and `Math.hypot(...v)` throw
- `Float32Array.prototype.set()` with a math object copies nothing; use `WriteTo()`.
- Passing a plain array into a class method is not detected; the result contains `NaN` or `undefined`
- `Object.freeze()` on a vector makes `Set()`, `SetAxis()`, and `Into` writes into it throw

## Vector operations

- `Normalize(fallback)` returns a copy of the fallback when the length is at most `1e-12`; the fallback must be a vector and is not normalized
- The default fallback is `(1, 0)` for `Vector2` and `(1, 0, 0)` for `Vector3`
- `Lerp` uses `start + (end - start) * alpha`; it does not clamp `alpha`, so values outside `[0, 1]` extrapolate
- `GetAxis()` and `SetAxis()` throw `RangeError` for an axis outside the vector

## Rays

- `Ray3` stores its `origin` and `direction` vectors; defaults are `(0, 0, 0)` and `(0, 0, -1)`
- `ClosestParameterToLine(lineOrigin, lineDirection)` returns `t` for `lineOrigin + lineDirection * t`, at the closest point between the line and the ray's direction line
- It returns `null` when the direction vectors are nearly parallel, including a zero-length direction
- Scaling either direction leaves the closest point unchanged; scaling `lineDirection` changes the returned parameter because `t` uses that vector's length
- The closest-point calculation uses the infinite line along the ray direction; it does not clamp the closest pair to the ray's forward half
- `IntersectBounds(bounds)` returns the nearest non-negative parameter where the ray enters the bounds; it returns `0` when the ray starts inside and `null` when the bounds are missed or lie behind the ray
- `IntersectTriangle(a, b, c)` returns the non-negative hit parameter for a triangle from either side; it returns `null` for a parallel ray, a point outside the triangle, or a hit behind the ray origin

## Bounds operations

- `Bounds3.FromPoints(points)` finds the minimum and maximum on each axis
- An empty point list returns minimum `(Infinity, Infinity, Infinity)` and maximum `(-Infinity, -Infinity, -Infinity)`
- `Bounds3.Union(left, right)` returns new bounds that contain both inputs
- `Bounds3.Overlaps(left, right)` treats touching bounds as overlapping
- `Bounds3.GetCorners(bounds)` returns eight new `Vector3` corners
- `Bounds3.Transform(bounds, matrix)` transforms all eight corners with `Matrix4.TransformPoint()` and returns an axis-aligned bound around the result
- Bounds methods expect correctly structured values and do not validate their input

## Matrix operations

- `Matrix2.Invert()` and `Matrix3.Invert()` write zeros when the determinant is non-finite or too close to zero
- `Matrix3.FromQuaternion()` returns an identity matrix when the quaternion is zero or has a non-finite length
- `Matrix4.FromTRS()` takes an Euler rotation; `Matrix4.FromQuaternionTRS()` takes a quaternion
- `Matrix4.TransformPoint(point)` returns the affine-transformed point; `TransformPointInto(point, out)` writes it into `out`. Both include translation and do not divide by `w`
- `Matrix4.InvertAffineInto(matrix, out)` writes an affine inverse and returns `out`; it returns `null` for a zero or non-finite determinant and throws `TypeError` when `out` aliases `matrix`
- `Matrix4.ViewFromTransform()` takes a position and an Euler rotation; `Matrix4.ViewFromWorld()` takes a camera world matrix
- `Matrix4.ViewFromWorld()` throws `RangeError` when the world matrix is singular or non-finite
- `Matrix4.NormalFromWorld()` returns an identity normal matrix for a singular, near-singular, or non-finite world matrix
- All projection parameters must be finite. `Matrix4.Perspective()` requires a field of view greater than `0` and less than π, a positive aspect ratio and near plane, and a far plane greater than the near plane
- `Matrix4.Orthographic()` requires a positive vertical size and aspect ratio, a positive near plane, and a far plane greater than the near plane
- Invalid projection parameters throw `RangeError`

## Quaternion operations

- `FromEuler()` returns a normalized quaternion; `ToEuler()` first normalizes its input
- `FromAxisAngle()` and `FromAxisAngleInto()` expect a unit axis and an angle in radians; positive angles follow the right-hand rule
- `Normalize()` returns identity `(0, 0, 0, 1)` when the length is non-finite or at most `1e-12`
- `Multiply()` and `Integrate()` normalize their output
- `Slerp()` requires `alpha` from `0` to `1` and throws `RangeError` otherwise. It selects the shorter path and uses normalized linear interpolation for nearly matching orientations
- `AngularVelocity()` requires a positive finite time step and throws `RangeError` otherwise. It returns zero for a negligible rotation

## Euler and snap helpers

- `ToEulerNearInto(quaternion, reference, out)` checks two equivalent Euler branches, shifts them by full turns near `reference`, and writes the closer result to `out`. Reusing the previous frame's Euler values keeps changing rotations continuous across angle wraps
- `RemoveFloatNoise(value)` returns `Number(value.toPrecision(12))`
- `SnapToStep(value, step)` rounds to the nearest multiple of `step` and uses `RemoveFloatNoise()` on the result

## Vector input

- `GetVector3Values(value)` converts a `Vector3` to a new array and returns any other value unchanged
- `ReadVector3Array(value, name, { nonNegative })` accepts an array or `Vector3` and returns a validated plain-array copy
- `ReadVector3(value, name, { nonNegative })` accepts an array of exactly three finite numbers or a `Vector3` with finite fields
- The `nonNegative` option also requires each value to be zero or greater
- `ReadColor3()` applies the same rules to an array and returns an array
- `ReadVector4()` requires an array of exactly four finite numbers
- All readers return new values and throw `TypeError` with "`<name>` must contain three finite numbers." (or four) for invalid input; typed arrays are rejected

## Design choices and tradeoffs

- **Classes with named fields.** Code reads `v.x` instead of `v[0]`; every runtime caller had to change, and arrays remain at JSON, asset, and GPU seams.
- **Both method forms.** New-object methods are easiest to read but allocate; `Into` methods avoid allocation but let two variables share one object.
- **`Float32Array` only for `Matrix4`.** GPU upload is one copy and render results match the GPU; `Matrix2` and `Matrix3` keep 64-bit precision for physics.

## Current scope

- There is no `Vector4` class; four-value colors stay arrays
- There is no general `Matrix4.Invert()` method
- There are no `Negate()`, `Distance()`, or component-wise min, max, and clamp methods; callers use existing methods or local helpers
- The math classes do not manage scene entities, transforms, or camera settings

## Source

- `src/math/vector2.js`
- `src/math/vector3.js`
- `src/math/ray3.js`
- `src/math/quaternion.js`
- `src/math/euler.js`
- `src/math/matrix2.js`
- `src/math/matrix3.js`
- `src/math/matrix4.js`
- `src/math/bounds3.js`
- `src/math/snap.js`
- `src/math/vector-input.js`
