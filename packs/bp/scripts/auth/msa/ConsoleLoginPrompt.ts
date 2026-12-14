import type { LoginPrompt } from "./LoginPrompt.ts";
import type { MsaDeviceCode } from "./MsaDeviceCode.ts";

/** Prints sign-in instructions to the server console. */
export class ConsoleLoginPrompt implements LoginPrompt {
    constructor(private readonly prefix: string) {}

    showCode(code: MsaDeviceCode): void {
        const minutes = Math.round((code.expiresAt - Date.now()) / 60_000);
        console.warn(
            `${this.prefix} Sign in the account to broadcast with (use an alt account): open ${code.verificationUri} ` +
                `and enter the code ${code.userCode} (valid for ${minutes} minutes).`,
        );
    }

    signedIn(): void {
        console.info(`${this.prefix} Microsoft account signed in.`);
    }
}
