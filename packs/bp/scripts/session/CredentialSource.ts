import type { Credentials } from "../auth/Credentials.ts";

/** Gives up-to-date credentials of the signed-in account; `AuthManager` is one. */
export interface CredentialSource {
    /** @param gameVersion The server's version, e.g. `1.26.70`, which the Minecraft session is started for */
    getCredentials(gameVersion: string): Promise<Credentials>;
}
