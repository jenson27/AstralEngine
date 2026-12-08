import assert from "node:assert/strict";
import test from "node:test";
import { GetErrorMessage } from "../../src/editor/shared/error-message.js";

test("formats Error and non-Error values", () => {
    assert.equal(GetErrorMessage(new Error("failure")), "failure");
    assert.equal(GetErrorMessage(17), "17");
});
