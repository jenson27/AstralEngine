export class GltfAnimationFixture {
    constructor(nodes, sceneNodes = [0]) {
        this.document = {
            asset: { version: "2.0" },
            scene: 0,
            scenes: [{ nodes: sceneNodes }],
            nodes,
            meshes: [],
            bufferViews: [],
            accessors: [],
        };
        this._parts = [];
        this._length = 0;
        const position = this.AddAccessor(new Float32Array([
            0, 0, 0, 1, 0, 0, 0, 1, 0,
        ]), "VEC3");
        this.document.meshes.push({ primitives: [{ attributes: { POSITION: position } }] });
    }

    AddAccessor(values, type, normalized = false) {
        const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
        const componentType = new Map([
            [Float32Array, 5126], [Uint8Array, 5121],
            [Int8Array, 5120], [Int16Array, 5122],
            [Uint16Array, 5123], [Uint32Array, 5125],
        ]).get(values.constructor);
        if (!components || !componentType || values.length % components !== 0) {
            throw new TypeError("Accessor values and type must be compatible.");
        }
        while (this._length % 4 !== 0) {
            this._parts.push(new Uint8Array(1));
            this._length += 1;
        }
        const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
        const bufferView = this.document.bufferViews.length;
        this.document.bufferViews.push({ buffer: 0, byteOffset: this._length, byteLength: bytes.length });
        this._parts.push(bytes);
        this._length += bytes.length;
        const accessor = this.document.accessors.length;
        this.document.accessors.push({
            bufferView, componentType, count: values.length / components, type,
            ...(normalized ? { normalized: true } : {}),
        });
        return accessor;
    }

    AddSkin(joints, inverseBindMatrices = null, name = null) {
        this.document.skins ??= [];
        const skin = { joints: [...joints] };
        if (name !== null) {
            skin.name = name;
        }
        if (inverseBindMatrices !== null) {
            skin.inverseBindMatrices = this.AddAccessor(inverseBindMatrices, "MAT4");
        }
        const skinIndex = this.document.skins.length;
        this.document.skins.push(skin);
        return skinIndex;
    }

    AddSkinAttributes(joints, weights, { normalizedWeights = false } = {}) {
        const attributes = this.document.meshes[0].primitives[0].attributes;
        attributes.JOINTS_0 = this.AddAccessor(joints, "VEC4");
        attributes.WEIGHTS_0 = this.AddAccessor(weights, "VEC4", normalizedWeights);
    }

    Build() {
        this.document.buffers = [{ byteLength: this._length }];
        const json = new TextEncoder().encode(JSON.stringify(this.document));
        const jsonLength = Math.ceil(json.length / 4) * 4;
        const binLength = Math.ceil(this._length / 4) * 4;
        const glb = new ArrayBuffer(12 + 8 + jsonLength + 8 + binLength);
        const view = new DataView(glb);
        view.setUint32(0, 0x46546c67, true);
        view.setUint32(4, 2, true);
        view.setUint32(8, glb.byteLength, true);
        view.setUint32(12, jsonLength, true);
        view.setUint32(16, 0x4e4f534a, true);
        const jsonBytes = new Uint8Array(glb, 20, jsonLength);
        jsonBytes.fill(0x20);
        jsonBytes.set(json);
        const binHeader = 20 + jsonLength;
        view.setUint32(binHeader, binLength, true);
        view.setUint32(binHeader + 4, 0x004e4942, true);
        let offset = binHeader + 8;
        for (const part of this._parts) {
            new Uint8Array(glb, offset, part.length).set(part);
            offset += part.length;
        }
        return glb;
    }
}
