import type { HttpTransport } from "../../net/HttpTransport.ts";
import { JsonFormatError } from "../../util/JsonFormatError.ts";
import { XboxAuthClient } from "./XboxAuthClient.ts";
import { XboxProfile } from "./XboxProfile.ts";
import type { XstsToken } from "./XstsToken.ts";

/** Reads the signed-in account's XUID and gamertag. */
export class XboxProfileClient {
    static readonly URL = "https://profile.xboxlive.com/users/me/profile/settings?settings=Gamertag";

    constructor(private readonly transport: HttpTransport) {}

    /** @param xsts The `http://xboxlive.com` XSTS token */
    async getProfile(xsts: XstsToken): Promise<XboxProfile> {
        const response = await this.transport.send({
            method: "GET",
            url: XboxProfileClient.URL,
            headers: { Authorization: xsts.getAuthorizationHeader(), "x-xbl-contract-version": "3", Accept: "application/json" },
        });
        const user = XboxAuthClient.read(response).objects("profileUsers")[0];
        if (!user) {
            throw new JsonFormatError("The profile response has no user");
        }
        const gamertag = user.objects("settings").find((setting) => setting.string("id") === "Gamertag");
        if (!gamertag) {
            throw new JsonFormatError("The profile response has no gamertag");
        }
        return new XboxProfile(user.string("id"), gamertag.string("value"));
    }
}
