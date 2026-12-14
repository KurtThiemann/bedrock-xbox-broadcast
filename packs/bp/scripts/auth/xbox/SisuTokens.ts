import type { XboxToken } from "./XboxToken.ts";
import type { XstsToken } from "./XstsToken.ts";

/** What SISU authorization returns. */
export interface SisuTokens {
    user: XboxToken;
    title: XboxToken;
    /** XSTS for the relying party SISU was asked for. */
    authorization: XstsToken;
}
