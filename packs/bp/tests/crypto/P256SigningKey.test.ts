import { register } from "@minecraft/server-gametest";
import { sha256 } from "@noble/hashes/sha2.js";
import { P256SigningKey } from "../../scripts/crypto/P256SigningKey.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { TestBytes } from "../util/TestBytes.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// RFC 6979 A.2.5, P-256 with SHA-256, message "sample". The RFC's s is high, so it's normalized to n - s.
const RFC_KEY = "c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721";
const RFC_PUBLIC_KEY =
    "0460fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6" +
    "7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299";
const RFC_SIGNATURE =
    "efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716" +
    "0834e36ad29a83bf2bc9385e491d6099c8fdf9d1ed67aa7ea5f51f93782857a9";
const SAMPLE = Hex.decode("73616d706c65");

// The benchmark's key and 3 KB message; the signature is the one OpenSSL verified
const BENCH_PUBLIC_KEY = "032e070aa3aa2f166242dee11d5c4056e0fdba0ed973e616effc3db3f14bd4d424";
const BENCH_SIGNATURE =
    "1e60b007268adb2e73b1c65fefd08baff27588bcd95a5b31a8b026c4aa4fc56f" +
    "24676a84d656951e36a045dea4689c5241c015d96ccdd3f14b01b742efc47647";

register("P256SigningKey", "matches_rfc6979_vector", (test) => {
    const assert = new TestAssertions(test);
    const key = new P256SigningKey(Hex.decode(RFC_KEY));
    assert.equal(Hex.encode(key.getPublicKey()), RFC_PUBLIC_KEY, "public key");
    const signature = key.sign(SAMPLE);
    assert.equal(Hex.encode(signature), RFC_SIGNATURE, "signature");
    test.assert(key.verify(signature, SAMPLE), "signature does not verify");
    test.succeed();
});

register("P256SigningKey", "signs_deterministically", (test) => {
    const assert = new TestAssertions(test);
    const key = new P256SigningKey(sha256(TestBytes.filler(32, 1)));
    const message = TestBytes.filler(3072, 7);
    assert.equal(Hex.encode(key.getPublicKey(true)), BENCH_PUBLIC_KEY, "compressed public key");
    assert.equal(Hex.encode(key.sign(message)), BENCH_SIGNATURE, "first signature");
    assert.equal(Hex.encode(key.sign(message)), BENCH_SIGNATURE, "second signature");
    assert.equal(Hex.encode(key.signDigest(sha256(message))), BENCH_SIGNATURE, "signature of the digest");
    test.assert(key.sign(message).length === P256SigningKey.SIGNATURE_LENGTH, "signature length");
    test.succeed();
});

register("P256SigningKey", "verify_rejects_changes", (test) => {
    const key = new P256SigningKey(Hex.decode(RFC_KEY));
    const signature = key.sign(SAMPLE);

    const otherMessage = Uint8Array.from(SAMPLE);
    otherMessage[0] ^= 1;
    test.assert(!key.verify(signature, otherMessage), "changed message verifies");

    const otherSignature = Uint8Array.from(signature);
    otherSignature[40] ^= 1;
    test.assert(!key.verify(otherSignature, SAMPLE), "changed signature verifies");

    const otherKey = new P256SigningKey(sha256(TestBytes.filler(32, 1)));
    test.assert(!otherKey.verify(signature, SAMPLE), "another key's signature verifies");
    test.succeed();
});

register("P256SigningKey", "rejects_invalid_keys", (test) => {
    const assert = new TestAssertions(test);
    const order = Hex.decode("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
    assert.throws(Error, () => new P256SigningKey(new Uint8Array(32)), "zero");
    assert.throws(Error, () => new P256SigningKey(new Uint8Array(31).fill(1)), "31 bytes");
    assert.throws(Error, () => new P256SigningKey(new Uint8Array(33).fill(1)), "33 bytes");
    assert.throws(Error, () => new P256SigningKey(order), "the group order");
    test.succeed();
});
