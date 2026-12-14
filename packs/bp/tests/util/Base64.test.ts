import { register } from "@minecraft/server-gametest";
import { Base64 } from "../../scripts/util/Base64.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { Utf8 } from "../../scripts/util/Utf8.ts";
import { TestAssertions } from "./TestAssertions.ts";

// RFC 4648 section 10
const RFC_CASES: [string, string][] = [
    ["", ""],
    ["f", "Zg=="],
    ["fo", "Zm8="],
    ["foo", "Zm9v"],
    ["foob", "Zm9vYg=="],
    ["fooba", "Zm9vYmE="],
    ["foobar", "Zm9vYmFy"],
];

register("Base64", "matches_rfc4648", (test) => {
    const assert = new TestAssertions(test);
    for (const [text, encoded] of RFC_CASES) {
        assert.equal(Base64.encode(Utf8.encode(text)), encoded, `encode ${text}`);
        assert.equal(Utf8.decode(Base64.decode(encoded)), text, `decode ${encoded}`);
        assert.equal(Utf8.decode(Base64.decode(encoded.replace(/=/g, ""))), text, `decode unpadded ${encoded}`);
    }
    test.succeed();
});

register("Base64", "url_safe_alphabet", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(Base64.encode(Hex.decode("fbffbf")), "+/+/", "standard");
    assert.equal(Base64.encodeUrl(Hex.decode("fbffbf")), "-_-_", "url-safe");
    assert.equal(Base64.encodeUrl(Hex.decode("fbff")), "-_8", "url-safe has no padding");
    assert.equal(Hex.encode(Base64.decode("-_8")), "fbff", "decode url-safe");
    assert.equal(Hex.encode(Base64.decode("+/8=")), "fbff", "decode standard");
    test.succeed();
});

register("Base64", "rejects_invalid_input", (test) => {
    const assert = new TestAssertions(test);
    for (const bad of ["Z", "Zg=", "Zm9v=", "Zm 9v", "Zm9v!", "é"]) {
        assert.throws(Error, () => Base64.decode(bad), JSON.stringify(bad));
    }
    test.succeed();
});
