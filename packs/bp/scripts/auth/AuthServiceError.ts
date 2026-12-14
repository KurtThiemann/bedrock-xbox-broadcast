/** A Microsoft, Xbox, PlayFab or Minecraft service refused a request. */
export class AuthServiceError extends Error {
    /**
     * @param service Which service, for messages
     * @param status HTTP status
     * @param code The service's error code, e.g. `invalid_grant` or `XO_E_ACCOUNT_CREATION_REQUIRED`
     */
    constructor(
        readonly service: string,
        readonly status: number,
        readonly code: string | undefined,
        message: string,
    ) {
        super(`${service}: ${message} (HTTP ${status}${code ? `, ${code}` : ""})`);
        this.name = "AuthServiceError";
    }

    /** The refresh token was revoked or expired: the account must sign in again. */
    isInvalidGrant(): boolean {
        return this.code === "invalid_grant";
    }

    /** Whether trying again later may help: rate limits and server errors. */
    isTransient(): boolean {
        return this.status === 429 || this.status >= 500;
    }
}
