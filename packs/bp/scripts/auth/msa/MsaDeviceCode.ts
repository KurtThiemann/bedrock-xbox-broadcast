/** A code the account owner enters at the verification URL to sign in. */
export class MsaDeviceCode {
    constructor(
        readonly deviceCode: string,
        readonly userCode: string,
        readonly verificationUri: string,
        /** How long to wait between polls */
        readonly intervalMs: number,
        /** Unix milliseconds */
        readonly expiresAt: number,
    ) {}
}
