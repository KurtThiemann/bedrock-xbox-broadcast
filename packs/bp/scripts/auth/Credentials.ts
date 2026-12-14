import type { MinecraftSession } from "./minecraft/MinecraftSession.ts";
import type { XboxProfile } from "./xbox/XboxProfile.ts";
import type { XboxToken } from "./xbox/XboxToken.ts";
import type { XstsToken } from "./xbox/XstsToken.ts";

/** What the rest of the addon needs from the signed-in account, all valid for at least the refresh margin. */
export class Credentials {
    constructor(
        readonly profile: XboxProfile,
        /** XSTS for `http://xboxlive.com`: session directory, presence, social */
        readonly xboxLive: XstsToken,
        /** The `MCToken` for signaling */
        readonly minecraft: MinecraftSession,
        /** When this changes, sessions should be created again (as Broadcaster does) */
        readonly deviceToken: XboxToken,
    ) {}

    /** `XBL3.0 x=<uhs>;<token>` */
    getXboxLiveHeader(): string {
        return this.xboxLive.getAuthorizationHeader();
    }
}
