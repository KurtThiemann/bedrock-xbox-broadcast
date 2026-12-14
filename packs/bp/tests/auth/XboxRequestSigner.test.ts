import { register } from "@minecraft/server-gametest";
import { XboxRequestSigner } from "../../scripts/auth/xbox/XboxRequestSigner.ts";
import { P256SigningKey } from "../../scripts/crypto/P256SigningKey.ts";
import { Base64 } from "../../scripts/util/Base64.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// Built in Node with native BigInt and Buffers; the signature verifies with Node's own ECDSA
const KEY = new P256SigningKey(Hex.decode("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721"));
const URL = "https://device.auth.xboxlive.com/device/authenticate";
const AUTHORIZATION = "XBL3.0 x=1;t";
const BODY = '{"a":"é"}';
const TIME = 1_800_000_000_123;
const CONTENT =
    "000000010001dda4c66b33800000504f5354002f6465766963652f61757468656e7469636174650058424c332e3020783d313b74007b2261223a22c3a9227d00";
const HEADER =
    "AAAAAQHdpMZrM4AAlb2X+oYdHad8H6htX52uSrHCdUhDz0o27LcN9qNDSRt2YaqlAp47H1OSw8mDBC2HXYoEZhFZGJnJu2hIndzivg==";

register("XboxRequestSigner", "file_time", (test) => {
    const assert = new TestAssertions(test);
    const cases: [number, string][] = [
        [0, "019db1ded53e8000"],
        [1_700_000_000_999, "01da1747c66d0000"],
        [TIME, "01dda4c66b338000"],
        [4_102_444_800_000, "022f716377640000"],
    ];
    for (const [ms, hex] of cases) {
        assert.equal(Hex.encode(XboxRequestSigner.fileTime(ms)), hex, `${ms}`);
    }
    test.succeed();
});

register("XboxRequestSigner", "signs_like_reference", (test) => {
    const assert = new TestAssertions(test);
    const signer = new XboxRequestSigner(KEY);
    const content = signer.signedContent("POST", URL, AUTHORIZATION, BODY, XboxRequestSigner.fileTime(TIME));
    assert.equal(Hex.encode(content), CONTENT, "signed content");
    const header = signer.sign("POST", URL, AUTHORIZATION, BODY, TIME);
    assert.equal(header, HEADER, "header");
    test.assert(KEY.verify(Base64.decode(header).subarray(12), content), "signature does not verify");
    assert.throws(RangeError, () => signer.sign("POST", `${URL}?q=1`, "", "", TIME), "query");
    test.succeed();
}).maxTicks(100);

register("XboxRequestSigner", "proof_key", (test) => {
    // x and y as Node exports the key as a JWK
    new TestAssertions(test).equal(new XboxRequestSigner(KEY).getProofKey(), {
        kty: "EC",
        alg: "ES256",
        crv: "P-256",
        use: "sig",
        x: "YP7UuiVanTHJYet0xjVtaMBJuJI7Yfps5mliLmDyn7Y",
        y: "eQP-EAi4vJmkGunpVii8ZPLxsgwtfp9Rd6PClNRGIpk",
    }, "jwk");
    test.succeed();
}).maxTicks(100);
