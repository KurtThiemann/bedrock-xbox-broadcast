import type { MsaDeviceCode } from "./MsaDeviceCode.ts";

/** Tells the server owner how to sign in. */
export interface LoginPrompt {
    /** A new code to enter; replaces any earlier one. */
    showCode(code: MsaDeviceCode): void;
    /** The code was entered and accepted. */
    signedIn(): void;
}
