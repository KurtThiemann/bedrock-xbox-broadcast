import { register } from "@minecraft/server-gametest";
import { Hex } from "../../scripts/util/Hex.ts";
import { Utf8 } from "../../scripts/util/Utf8.ts";
import { TestAssertions } from "./TestAssertions.ts";

// Expected bytes from Node's TextEncoder
const CASES: [string, string][] = [
    ["", ""],
    ["abc", "616263"],
    ["é", "c3a9"],
    ["€", "e282ac"],
    ["😀", "f09f9880"],
    ["gamertag ✓ 名前 😀", "67616d657274616720e29c9320e5908de5898d20f09f9880"],
];

register("Utf8", "matches_text_encoder", (test) => {
    const assert = new TestAssertions(test);
    for (const [text, hex] of CASES) {
        assert.equal(Hex.encode(Utf8.encode(text)), hex, `encode ${text}`);
        assert.equal(Utf8.decode(Hex.decode(hex)), text, `decode ${text}`);
    }
    assert.equal(Hex.encode(Utf8.encode("a\ud800b")), "61efbfbd62", "lone surrogate");
    test.succeed();
});

register("Utf8", "replaces_invalid_bytes", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(Utf8.decode(Hex.decode("61ff62")), "a�b", "invalid lead byte");
    assert.equal(Utf8.decode(Hex.decode("61c3")), "a�", "truncated sequence");
    assert.equal(Utf8.decode(Hex.decode("c0af")), "��", "overlong");
    assert.equal(Utf8.decode(Hex.decode("eda080")), "���", "encoded surrogate");
    test.succeed();
});

register("Utf8", "long_text", (test) => {
    const text = "x€😀".repeat(20000);
    new TestAssertions(test).equal(Utf8.decode(Utf8.encode(text)) === text, true, "round trip");
    test.succeed();
});
