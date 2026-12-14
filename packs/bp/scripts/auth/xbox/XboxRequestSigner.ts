import type { P256SigningKey } from "../../crypto/P256SigningKey.ts";
import { Base64 } from "../../util/Base64.ts";
import { Bytes } from "../../util/Bytes.ts";
import { Utf8 } from "../../util/Utf8.ts";

/** The proof key as a JWK, in the field order MinecraftAuth sends. */
export interface ProofKey {
    kty: "EC";
    alg: "ES256";
    crv: "P-256";
    use: "sig";
    x: string;
    y: string;
}

/**
 * Signs Xbox Live requests with the device key (the `Signature` header).
 *
 * Signed content: int32 policy version 1, 0, int64 FILETIME, 0, method, 0, path, 0, Authorization header, 0, body, 0
 * (all big-endian). The header is Base64 of int32 1, int64 FILETIME and the 64-byte r ‖ s signature.
 */
export class XboxRequestSigner {
    static readonly POLICY_VERSION = 1;
    /** Seconds from 1601-01-01 (the FILETIME epoch) to 1970-01-01. */
    static readonly EPOCH_DIFFERENCE = 11644473600;

    constructor(private readonly key: P256SigningKey) {}

    getProofKey(): ProofKey {
        const publicKey = this.key.getPublicKey(false);
        return {
            kty: "EC",
            alg: "ES256",
            crv: "P-256",
            use: "sig",
            x: Base64.encodeUrl(publicKey.subarray(1, 33)),
            y: Base64.encodeUrl(publicKey.subarray(33, 65)),
        };
    }

    /**
     * @param url Absolute URL without a query (the signed requests have none, and implementations disagree on how a
     *   query is signed)
     * @param unixMs The time to sign with, from {@link XboxClock}
     * @returns The `Signature` header value
     */
    sign(method: string, url: string, authorization: string, body: string, unixMs: number): string {
        const fileTime = XboxRequestSigner.fileTime(unixMs);
        const signature = this.key.sign(this.signedContent(method, url, authorization, body, fileTime));
        return Base64.encode(Bytes.concat(XboxRequestSigner.int32(XboxRequestSigner.POLICY_VERSION), fileTime, signature));
    }

    /** The bytes that get signed. */
    signedContent(method: string, url: string, authorization: string, body: string, fileTime: Uint8Array): Uint8Array {
        const zero = Uint8Array.of(0);
        return Bytes.concat(
            XboxRequestSigner.int32(XboxRequestSigner.POLICY_VERSION), zero,
            fileTime, zero,
            Utf8.encode(method), zero,
            Utf8.encode(XboxRequestSigner.path(url)), zero,
            Utf8.encode(authorization), zero,
            Utf8.encode(body), zero,
        );
    }

    /**
     * Whole seconds of `unixMs` as a big-endian int64 FILETIME (100 ns units since 1601). Without BigInt: FILETIME is
     * s × 10⁷ = (s × 78125) × 2⁷, and s × 78125 stays below 2⁵³, so both halves come out exact.
     */
    static fileTime(unixMs: number): Uint8Array {
        const seconds = Math.floor(unixMs / 1000) + XboxRequestSigner.EPOCH_DIFFERENCE;
        const scaled = seconds * 78125;
        const high = Math.floor(scaled / 2 ** 25);
        const low = (scaled % 2 ** 25) * 2 ** 7;
        const out = new Uint8Array(8);
        const view = new DataView(out.buffer);
        view.setUint32(0, high);
        view.setUint32(4, low);
        return out;
    }

    private static path(url: string): string {
        const m = /^https?:\/\/[^/?#]+(\/[^?#]*)?$/.exec(url);
        if (!m) {
            throw new RangeError(`Can only sign absolute URLs without a query or fragment: ${url}`);
        }
        return m[1] ?? "/";
    }

    private static int32(value: number): Uint8Array {
        const out = new Uint8Array(4);
        new DataView(out.buffer).setUint32(0, value);
        return out;
    }
}
