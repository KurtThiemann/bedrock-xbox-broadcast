import type { HttpTransport } from "../../net/HttpTransport.ts";
import { JsonReader } from "../../util/JsonReader.ts";
import { AuthServiceError } from "../AuthServiceError.ts";
import type { XstsToken } from "../xbox/XstsToken.ts";
import { PlayFabSession } from "./PlayFabSession.ts";

/** Logs in to Minecraft's PlayFab title with Xbox Live. */
export class PlayFabClient {
    static readonly TITLE_ID = "20CA2";
    static readonly LOGIN_URL = "https://20ca2.playfabapi.com/Client/LoginWithXbox";
    private static readonly SERVICE = "PlayFab";

    constructor(private readonly transport: HttpTransport) {}

    /** @param xsts The XSTS token for PlayFab's relying party */
    async loginWithXbox(xsts: XstsToken): Promise<PlayFabSession> {
        const response = await this.transport.send({
            method: "POST",
            url: PlayFabClient.LOGIN_URL,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
                CreateAccount: true,
                InfoRequestParameters: { GetPlayerProfile: true, GetUserAccountInfo: true },
                TitleId: PlayFabClient.TITLE_ID,
                XboxToken: xsts.getAuthorizationHeader(),
            }),
        });
        if (!response.isSuccess()) {
            let code: string | undefined;
            let message = response.body.slice(0, 200) || "login refused";
            try {
                const json = JsonReader.parse(response.body, "error");
                code = json.optionalString("error");
                message = json.optionalString("errorMessage") ?? message;
            } catch {
                // Not JSON
            }
            throw new AuthServiceError(PlayFabClient.SERVICE, response.status, code, message);
        }
        const data = JsonReader.parse(response.body, `${PlayFabClient.SERVICE} response`).object("data");
        return new PlayFabSession(data.string("SessionTicket"), data.string("PlayFabId"), data.object("EntityToken").isoTime("TokenExpiration"));
    }
}
