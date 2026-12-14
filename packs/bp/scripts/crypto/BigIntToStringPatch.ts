/**
 * Replaces `BigInt.prototype.toString` where the script engine gets it wrong.
 *
 * BDS (1.26.70) embeds a QuickJS whose BigInt-to-string conversion miscounts digits when the top limb is zero,
 * which happens for positive values with their top bit set (`2n ** 63n`, P-256's order, ...): the result is
 * padded with zeros or garbage, and radix 10 can throw "out of memory". Fixed upstream in QuickJS on 2025-05-29
 * (bellard/quickjs 638ec8c, #412). BigInt arithmetic and `Number(bigint)` are correct, so the replacement
 * converts with those: 32-bit chunks via `%` and `/`, each printed by `Number.prototype.toString`.
 *
 * Only `BigInt.prototype.toString` is replaced. `String(x)`, template literals and `+` concatenation still go
 * through the engine's conversion, so call `x.toString()` explicitly. `BigInt.asUintN` is also broken there
 * (fixed upstream 2026-09-26) and isn't patched: avoid it.
 */
export class BigIntToStringPatch {
    /** The engine's own `BigInt.prototype.toString`, before any patch. */
    static readonly ORIGINAL: (this: bigint, radix?: number) => string = BigInt.prototype.toString;

    /** Largest chunk per radix: radix^digits, and digits, with radix^digits <= 2^32. */
    private static readonly chunks = new Map<number, { base: bigint; digits: number }>();

    private static installed = false;

    /** Whether the engine's conversion is broken. Uses a value that doesn't trip the out of memory case. */
    static isEngineBroken(): boolean {
        return BigIntToStringPatch.ORIGINAL.call(2n ** 63n, 16) !== "8000000000000000";
    }

    static isInstalled(): boolean {
        return BigIntToStringPatch.installed;
    }

    /**
     * Replaces `BigInt.prototype.toString` if the engine's is broken. Must run before any module that converts
     * BigInts at load time, such as `@noble/curves`, is evaluated: import this module before those.
     *
     * @returns whether the patch is installed
     */
    static install(): boolean {
        if (BigIntToStringPatch.installed || !BigIntToStringPatch.isEngineBroken()) {
            return BigIntToStringPatch.installed;
        }
        Object.defineProperty(BigInt.prototype, "toString", {
            value: function toString(this: unknown, radix?: number): string {
                return BigIntToStringPatch.toString(BigIntToStringPatch.thisBigIntValue(this), radix);
            },
            writable: true,
            enumerable: false,
            configurable: true,
        });
        BigIntToStringPatch.installed = true;
        return true;
    }

    /**
     * Converts like `BigInt.prototype.toString`, without the engine's conversion. Like the spec, the radix is
     * truncated to an integer, and undefined means 10.
     *
     * @throws RangeError if the radix isn't from 2 to 36
     */
    static toString(value: bigint, radixArgument?: number): string {
        const radix = radixArgument === undefined ? 10 : Math.trunc(Number(radixArgument)) || 0;
        if (radix < 2 || radix > 36) {
            throw new RangeError("toString() radix must be between 2 and 36");
        }
        const { base, digits } = BigIntToStringPatch.getChunk(radix);

        let rest = value < 0n ? -value : value;
        const parts: number[] = [];
        do {
            parts.push(Number(rest % base));
            rest /= base;
        } while (rest > 0n);

        let out = (parts[parts.length - 1] as number).toString(radix);
        for (let i = parts.length - 2; i >= 0; i--) {
            out += (parts[i] as number).toString(radix).padStart(digits, "0");
        }
        return value < 0n ? `-${out}` : out;
    }

    private static getChunk(radix: number): { base: bigint; digits: number } {
        let chunk = BigIntToStringPatch.chunks.get(radix);
        if (chunk === undefined) {
            let base = radix;
            let digits = 1;
            while (base * radix <= 2 ** 32) {
                base *= radix;
                digits++;
            }
            chunk = { base: BigInt(base), digits };
            BigIntToStringPatch.chunks.set(radix, chunk);
        }
        return chunk;
    }

    /** The spec's thisBigIntValue: a bigint or a BigInt wrapper object. */
    private static thisBigIntValue(value: unknown): bigint {
        if (typeof value === "bigint") {
            return value;
        }
        if (typeof value === "object" && value !== null && Object.prototype.toString.call(value) === "[object BigInt]") {
            return (value as { valueOf(): bigint }).valueOf();
        }
        throw new TypeError("BigInt.prototype.toString requires that 'this' be a BigInt");
    }
}

// Runs when this module is evaluated, so importing it first is enough to patch before noble loads
BigIntToStringPatch.install();
