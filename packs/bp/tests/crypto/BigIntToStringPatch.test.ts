import { register } from "@minecraft/server-gametest";
import { BigIntToStringPatch } from "../../scripts/crypto/BigIntToStringPatch.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

const RADIXES = [2, 10, 16, 36] as const;

// [value, radix 2, radix 10, radix 16, radix 36], computed by V8. Literals are parsed correctly by the engine.
const VECTORS: [bigint, string, string, string, string][] = [
    [0x0n, "0", "0", "0", "0"],
    [0x1n, "1", "1", "1", "1"],
    [-0x1n, "-1", "-1", "-1", "-1"],
    [0xffn, "11111111", "255", "ff", "73"],
    [0x80000000n, "10000000000000000000000000000000", "2147483648", "80000000", "zik0zk"],
    [0xffffffffn, "11111111111111111111111111111111", "4294967295", "ffffffff", "1z141z3"],
    [0x100000000n, "100000000000000000000000000000000", "4294967296", "100000000", "1z141z4"],
    [0x8000000000000000n, `1${"0".repeat(63)}`, "9223372036854775808", "8000000000000000", "1y2p0ij32e8e8"],
    [0xffffffffffffffffn, "1".repeat(64), "18446744073709551615", "ffffffffffffffff", "3w5e11264sgsf"],
    [0x10000000000000000n, `1${"0".repeat(64)}`, "18446744073709551616", "10000000000000000", "3w5e11264sgsg"],
    [-0x8000000000000000n, `-1${"0".repeat(63)}`, "-9223372036854775808", "-8000000000000000", "-1y2p0ij32e8e8"],
    // P-256's order n and prime p
    [
        0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n,
        "1111111111111111111111111111111100000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111110111100111001101111101010101101101001110001011110011110100001001111001110111001110010101100001011111100011000110010010101010001",
        "115792089210356248762697446949407573529996955224135760342422259061068512044369",
        "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
        "6dp5qc7tnj0m0gazijnpmwo1vsf5i84t4o1hm914kqua3vhpap",
    ],
    [
        0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn,
        "1111111111111111111111111111111100000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111",
        "115792089210356248762697446949407573530086143415290314195533631308867097853951",
        "ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
        "6dp5qc7tnj0m0gazijnpmwo1vwe5o45gjk1szj59vqctqekoov",
    ],
    // n * n and -(n * p)
    [
        0xfffffffe00000002fffffffe0000000079cdf55bd46147ae13124dd75f81f2260043661f1d819d019a02fcd85d724aa132ad5e5de469c27bab0dbaa15a1683a1n,
        "11111111111111111111111111111110000000000000000000000000000000101111111111111111111111111111111000000000000000000000000000000000011110011100110111110101010110111101010001100001010001111010111000010011000100100100110111010111010111111000000111110010001001100000000001000011011001100001111100011101100000011001110100000001100110100000001011111100110110000101110101110010010010101010000100110010101011010101111001011101111001000110100111000010011110111010101100001101101110101010000101011010000101101000001110100001",
        "13407807923699100001122556707991011683539144782337215714197757520644865594255708447001266928661527894129968741058748011543115770612445582455241619824608161",
        "fffffffe00000002fffffffe0000000079cdf55bd46147ae13124dd75f81f2260043661f1d819d019a02fcd85d724aa132ad5e5de469c27bab0dbaa15a1683a1",
        "14plki2xcsgatmvbh7axldl1mmotrfjwzhkhi07q96imi1ovowwbodz0bdl960w4wzduva5yq1zb2lo3ci1bjor63e8hjxyxjwdd",
    ],
    [
        -0xfffffffe00000002fffffffe00000000bce6faaeea30a3d6098926ecafc0f911f756a572b94a1ffda7179e84f3b9cac33f7c2aa358e8617b0c46353d039cdaafn,
        "-11111111111111111111111111111110000000000000000000000000000000101111111111111111111111111111111000000000000000000000000000000000101111001110011011111010101011101110101000110000101000111101011000001001100010010010011011101100101011111100000011111001000100011111011101010110101001010111001010111001010010100001111111111101101001110001011110011110100001001111001110111001110010101100001100111111011111000010101010100011010110001110100001100001011110110000110001000110001101010011110100000011100111001101101010101111",
        "-13407807923699100001122556707991011683549472069323894120037724805220154847760278492694367580430107362438969959977949812076806626214711254551305155593951919",
        "-fffffffe00000002fffffffe00000000bce6faaeea30a3d6098926ecafc0f911f756a572b94a1ffda7179e84f3b9cac33f7c2aa358e8617b0c46353d039cdaaf",
        "-14plki2xcsgatmvbh7axldl1mne67ewbtpjkjqsqplb45cdftt3wwp6ld4nofgmhrixpc2pw3vracoep1lry5ahu67r7zteg4kvj",
    ],
];

register("BigIntToStringPatch", "converts_like_v8", (test) => {
    const assert = new TestAssertions(test);
    VECTORS.forEach(([value, ...expected], row) => {
        RADIXES.forEach((radix, i) => {
            assert.equal(BigIntToStringPatch.toString(value, radix), expected[i], `vector ${row} radix ${radix}`);
        });
        assert.equal(BigIntToStringPatch.toString(value), expected[1], `vector ${row} default radix`);
    });
    test.succeed();
});

// Whichever is in place, the patch or a fixed engine, BigInt.prototype.toString has to be right
register("BigIntToStringPatch", "prototype_is_correct", (test) => {
    const assert = new TestAssertions(test);
    VECTORS.forEach(([value, ...expected], row) => {
        RADIXES.forEach((radix, i) => {
            assert.equal(value.toString(radix), expected[i], `vector ${row} radix ${radix}`);
        });
        assert.equal(value.toString(), expected[1], `vector ${row} no radix`);
    });
    assert.equal(Object(2n ** 63n).toString(16), "8000000000000000", "BigInt wrapper object");
    test.succeed();
});

register("BigIntToStringPatch", "installs_only_when_needed", (test) => {
    const broken = BigIntToStringPatch.isEngineBroken();
    console.info(`[BigIntToStringPatch] engine conversion broken: ${broken}, patch installed: ${BigIntToStringPatch.isInstalled()}`);
    test.assert(BigIntToStringPatch.isInstalled() === broken, "patch installed state doesn't match the engine");
    const descriptor = Object.getOwnPropertyDescriptor(BigInt.prototype, "toString");
    test.assert(descriptor?.enumerable === false, "toString is enumerable");
    test.assert(descriptor?.writable === true && descriptor?.configurable === true, "toString is not writable or configurable");
    test.succeed();
});

register("BigIntToStringPatch", "rejects_bad_arguments", (test) => {
    const assert = new TestAssertions(test);
    for (const radix of [0, 1, 37, 1.9, 37.5, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(RangeError, () => BigIntToStringPatch.toString(10n, radix), `static radix ${radix}`);
        assert.throws(RangeError, () => (10n).toString(radix), `prototype radix ${radix}`);
    }
    // The spec truncates the radix
    assert.equal(BigIntToStringPatch.toString(0x8000000000000000n, 16.9), "8000000000000000", "static radix 16.9");
    assert.equal((0x8000000000000000n).toString(16.9), "8000000000000000", "prototype radix 16.9");
    assert.throws(TypeError, () => BigInt.prototype.toString.call(5 as never), "number as this");
    assert.throws(TypeError, () => BigInt.prototype.toString.call({} as never), "object as this");
    test.succeed();
});
