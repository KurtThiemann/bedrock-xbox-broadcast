import { register } from "@minecraft/server-gametest";
import { gcmsiv } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Hex } from "../../scripts/util/Hex.ts";
import { TestBytes } from "../util/TestBytes.ts";
import { Stopwatch } from "../util/Stopwatch.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { Rfc8452Vectors } from "./Rfc8452Vectors.ts";

// Phase 0: do the libraries for the secret-derived keys and the encrypted store work in BDS's QuickJS?

function range(start: number, length: number): Uint8Array {
    return Uint8Array.from({ length }, (_, i) => start + i);
}

register("CipherVectors", "aes_gcm_siv_matches_rfc8452", (test) => {
    const assert = new TestAssertions(test);
    Rfc8452Vectors.ALL.forEach((v, i) => {
        const key = Hex.decode(v.key);
        const nonce = Hex.decode(v.nonce);
        const aad = Hex.decode(v.aad);
        assert.equal(Hex.encode(gcmsiv(key, nonce, aad).encrypt(Hex.decode(v.plaintext))), v.result, `encrypt #${i}`);
        assert.equal(Hex.encode(gcmsiv(key, nonce, aad).decrypt(Hex.decode(v.result))), v.plaintext, `decrypt #${i}`);
    });
    test.succeed();
});

register("CipherVectors", "aes_gcm_siv_rejects_tampering", (test) => {
    const assert = new TestAssertions(test);
    const v = Rfc8452Vectors.ALL[5];
    const sealed = Hex.decode(v.result);
    sealed[0] ^= 1;
    assert.throws(Error, () => gcmsiv(Hex.decode(v.key), Hex.decode(v.nonce), Hex.decode(v.aad)).decrypt(sealed), "changed ciphertext");
    const otherAad = Uint8Array.of(...Hex.decode(v.aad), 0);
    assert.throws(Error, () => gcmsiv(Hex.decode(v.key), Hex.decode(v.nonce), otherAad).decrypt(Hex.decode(v.result)), "changed aad");
    test.succeed();
});

register("CipherVectors", "hkdf_matches_rfc5869", (test) => {
    const assert = new TestAssertions(test);
    const ikm = new Uint8Array(22).fill(0x0b);
    assert.equal(Hex.encode(hkdf(sha256, ikm, range(0, 13), range(0xf0, 10), 42)),
        "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865", "test case 1");
    assert.equal(Hex.encode(hkdf(sha256, range(0, 80), range(0x60, 80), range(0xb0, 80), 82)),
        "b11e398dc80327a1c8e7f78c596a49344f012eda2d4efad8a050cc4c19afa97c59045a99cac7827271cb41c65e590e09da3275600c2f09b8367793a9aca3db71cc30c58179ec3e87c14c01d5c1f3434f1d87",
        "test case 2");
    assert.equal(Hex.encode(hkdf(sha256, ikm, new Uint8Array(0), new Uint8Array(0), 42)),
        "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8", "test case 3");
    test.succeed();
});

register("CipherVectors", "timing", (test) => {
    const key = TestBytes.filler(32, 1);
    const nonce = TestBytes.filler(12, 2);
    const aad = TestBytes.filler(20, 3);
    const plaintext = TestBytes.filler(4096, 4);
    const encrypt = new Stopwatch();
    const decrypt = new Stopwatch();
    const derive = new Stopwatch();
    let sealed = new Uint8Array(0);
    for (let i = 0; i < 5; i++) {
        sealed = encrypt.measure(() => gcmsiv(key, nonce, aad).encrypt(plaintext));
        decrypt.measure(() => gcmsiv(key, nonce, aad).decrypt(sealed));
        derive.measure(() => hkdf(sha256, key, undefined, TestBytes.filler(30, i), 32));
    }
    console.info(`[cipher timing] 4 KB encrypt ${encrypt}, decrypt ${decrypt}, hkdf ${derive}`);
    test.succeed();
});
