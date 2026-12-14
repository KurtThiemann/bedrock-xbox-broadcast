import { register } from "@minecraft/server-gametest";
import { Hex } from "../../scripts/util/Hex.ts";
import { Uuid } from "../../scripts/util/Uuid.ts";
import { TestAssertions } from "./TestAssertions.ts";

register("Uuid", "formats_version_4", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(Uuid.fromBytes(Hex.decode("ffffffffffffffffffffffffffffffff")), "ffffffff-ffff-4fff-bfff-ffffffffffff", "all ones");
    assert.equal(Uuid.fromBytes(new Uint8Array(16)), "00000000-0000-4000-8000-000000000000", "all zeros");
    assert.throws(RangeError, () => Uuid.fromBytes(new Uint8Array(15)), "15 bytes");
    test.succeed();
});
