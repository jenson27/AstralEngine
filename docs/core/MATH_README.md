# Math Utilities

## Purpose

The math module provides vector, matrix, quaternion, bounds, and vector-input validation operations for transforms, cameras, graphics, and physics. It does not own scene transform or camera state; the `Transform` component and camera systems own that state, while the renderer consumes the resulting matrices. See [Transform](../components/TRANSFORM_README.md) and [Camera](../components/graphics/CAMERA_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `Vector2.Add()` / `Subtract()` / `Scale()` | Writes 2D arithmetic results to an output array |
| `Vector2.Lerp()` | Interpolates or extrapolates between two 2D vectors |
| `Vector2.Dot()` / `Cross()` | Returns the dot product or 2D scalar cross product |
| `Vector2.LengthSquared()` / `Length()` | Returns the squared or regular vector length |
| `Vector2.Normalize()` | Returns a unit vector or the supplied fallback for a near-zero vector |
| `Vector3.Add()` / `Subtract()` / `Scale()` | Writes 3D arithmetic results to an output array |
| `Vector3.Lerp()` | Interpolates or extrapolates between two 3D vectors |
| `Vector3.Dot()` / `Cross()` | Returns the dot product or 3D cross-product vector |
| `Vector3.LengthSquared()` / `Length()` | Returns the squared or regular vector length |
| `Vector3.Normalize()` | Returns a unit vector or the supplied fallback for a near-zero vector |
| `ReadVector3()` / `ReadVector4()` | Validates vector arrays and returns copies |
| `Matrix2.Identity()` | Writes a 2 by 2 identity matrix |
| `Matrix2.Multiply()` | Multiplies two 2 by 2 matrices |
| `Matrix2.TransformVector()` | Transforms a 2D vector without translation |
| `Matrix2.Determinant()` | Returns a 2 by 2 matrix determinant |
| `Matrix2.Invert()` | Writes the inverse or a zero matrix when the input is singular |
| `Matrix3.Multiply()` | Multiplies two 3 by 3 matrices |
| `Matrix3.TransformVector()` | Transforms a 3D vector without translation |
| `Matrix3.FromQuaternion()` | Creates a 3 by 3 rotation matrix from a quaternion |
| `Matrix3.Transpose()` | Transposes a 3 by 3 matrix |
| `Matrix3.RotateInertiaTensor()` | Rotates an inertia tensor by a quaternion |
| `Matrix3.Invert()` | Writes the inverse or a zero matrix when the input is singular |
| `Matrix4.Identity()` | Writes a 4 by 4 identity matrix |
| `Matrix4.FromTRS()` / `FromQuaternionTRS()` | Builds a transform matrix from position, rotation, and scale |
| `Matrix4.ViewFromTransform()` / `ViewFromWorld()` | Builds a camera view matrix from a transform or world matrix |
| `Matrix4.Perspective()` / `Orthographic()` | Builds perspective or orthographic projection matrices |
| `Matrix4.Multiply()` | Multiplies two 4 by 4 matrices |
| `Matrix4.NormalFromWorld()` | Builds a normal matrix from a world matrix |
| `Bounds3.FromPoints()` / `Union()` | Creates bounds from points or combines two bounds |
| `Bounds3.Overlaps()` / `GetCorners()` | Tests bounds overlap or returns the eight corners |
| `Quaternion.FromEuler()` / `ToEuler()` | Converts between Euler angles and quaternion rotation |
| `Quaternion.Normalize()` | Normalizes a quaternion or returns the identity quaternion for invalid input |
| `Quaternion.Multiply()` | Composes two quaternion rotations and normalizes the result |
| `Quaternion.Conjugate()` | Returns the quaternion conjugate |
| `Quaternion.Rotate()` / `InverseRotate()` | Rotates a vector by a quaternion or its inverse |
| `Quaternion.Integrate()` | Advances a quaternion using angular velocity and elapsed time |
| `Quaternion.AngularVelocity()` | Derives angular velocity from two orientations and elapsed time |
| `Quaternion.Axes()` | Returns the three rotated basis axes |
| `Quaternion.Slerp()` | Interpolates between two orientations |

## Data layout and output buffers

- `Vector2` values use two array entries: `[x, y]`.
- `Vector3` values use three array entries: `[x, y, z]`.
- `Quaternion` values use `[x, y, z, w]`.
- `Bounds3` values use an object with `minimum` and `maximum` 3D vectors.
- `ReadVector3()` requires a JavaScript array of exactly three finite values. Its `nonNegative` option also requires each value to be zero or greater.
- `ReadVector4()` requires a JavaScript array of exactly four finite values.
- Both readers return copies and throw `TypeError` for invalid inputs.
- Matrices use column-major storage.
- The default output for vectors, quaternions, `Matrix2`, and `Matrix3` is a JavaScript array.
- `Matrix4` methods default to a 16-value `Float32Array`.
- Methods with an `out` parameter write into that buffer and return it. Callers can reuse buffers to reduce allocations.
- Inputs must have the expected number of values. The vector and matrix methods do not validate every input length.

## Vector operations

- `Add`, `Subtract`, and `Scale` write arithmetic results to `out`.
- `Dot` returns a scalar.
- `Vector2.Cross` returns a scalar determinant. `Vector3.Cross` returns a vector.
- `LengthSquared` avoids the square root used by `Length`.
- `Normalize` uses a fallback when length is at most `1e-12`. The fallback is copied as supplied and is not normalized.
- `Lerp` uses `start + (end - start) * alpha`. It does not clamp `alpha`, so values outside `[0, 1]` extrapolate.

## Bounds operations

- `Bounds3.FromPoints(points)` finds the minimum and maximum on each axis.
- An empty point list returns minimum `[Infinity, Infinity, Infinity]` and maximum `[-Infinity, -Infinity, -Infinity]`.
- `Bounds3.Union(left, right)` returns bounds that contain both inputs.
- `Bounds3.Overlaps(left, right)` treats touching bounds as overlapping.
- `Bounds3.GetCorners(bounds)` returns eight corner vectors.
- Bounds methods expect correctly structured values and do not validate their input.

## Matrix operations

- `Matrix2`, `Matrix3`, and `Matrix4` store values in column-major order.
- Matrix `Multiply` methods calculate `left × right`. They support using either input as `out`.
- `Matrix2.TransformVector()` and `Matrix3.TransformVector()` apply their matrix without translation.
- `Matrix3.FromQuaternion()` returns an identity matrix when the quaternion is zero or has a non-finite length.
- `Matrix4.FromTRS()` takes Euler rotation in radians. `Matrix4.FromQuaternionTRS()` takes a quaternion.
- `Matrix4.ViewFromTransform()` takes a position and Euler rotation. `Matrix4.ViewFromWorld()` takes a camera world matrix.
- All projection parameters must be finite. `Matrix4.Perspective()` requires a field of view greater than `0` and less than π, a positive aspect ratio and near plane, and a far plane greater than the near plane.
- `Matrix4.Orthographic()` requires a positive vertical size and aspect ratio, a positive near plane, and a far plane greater than the near plane.
- Invalid projection parameters throw `RangeError`.
- `Matrix2.Invert()` and `Matrix3.Invert()` write zeros when the determinant is non-finite or too close to zero.
- `Matrix4.NormalFromWorld()` returns an identity normal matrix for a singular, near-singular, or non-finite world matrix. Its output must not alias its input.
- `Matrix4.ViewFromWorld()` throws when the world matrix is singular or non-finite. Its output must not alias its input.

## Quaternion operations

- Euler angles use radians.
- `FromEuler()` returns a normalized quaternion. `ToEuler()` first normalizes its quaternion input.
- `Normalize()` returns identity `[0, 0, 0, 1]` when the input length is non-finite or at most `1e-12`.
- `Multiply()` normalizes its output.
- `Slerp()` requires `alpha` from `0` to `1`. It selects the shorter rotation path and uses normalized linear interpolation for nearly matching orientations.
- `AngularVelocity()` requires a positive finite time step. It returns zero for a negligible rotation.
- `Integrate()` normalizes the updated orientation.

## Current scope

- There is no `Vector4` algebra class; `ReadVector4()` only validates and copies four-value input.
- There is no general `Matrix4.Invert()` method.
- The math methods do not manage scene entities, transforms, or camera settings.
- Most input values are used directly; callers must provide correctly sized arrays and valid values.

## Source

- `src/math/vector2.js`
- `src/math/vector3.js`
- `src/math/matrix2.js`
- `src/math/matrix3.js`
- `src/math/matrix4.js`
- `src/math/quaternion.js`
- `src/math/bounds3.js`
- `src/math/vector-input.js`
