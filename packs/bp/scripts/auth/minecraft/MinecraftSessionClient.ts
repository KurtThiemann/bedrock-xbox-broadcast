import type { HttpTransport } from "../../net/HttpTransport.ts";
import { JsonReader } from "../../util/JsonReader.ts";
import { AuthServiceError } from "../AuthServiceError.ts";
import type { PlayFabSession } from "../playfab/PlayFabSession.ts";
import { MinecraftSession } from "./MinecraftSession.ts";

/** Starts a Minecraft services session (the `MCToken`) from a PlayFab login. */
export class MinecraftSessionClient {
    static readonly URL = "https://authorization.franchise.minecraft-services.net/api/v1.0/session/start";
    private static readonly SERVICE = "Minecraft services";

    constructor(private readonly transport: HttpTransport) {}

    /**
     * @param deviceId The device UUID (sent without dashes)
     * @param gameVersion e.g. `1.26.70`, from the server's own ping
     */
    async start(playFab: PlayFabSession, deviceId: string, gameVersion: string): Promise<MinecraftSession> {
        const response = await this.transport.send({
            method: "POST",
            url: MinecraftSessionClient.URL,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
                device: {
                    applicationType: "MinecraftPE",
                    gameVersion,
                    id: deviceId.replace(/-/g, ""),
                    memory: 34359738368,
                    hardwareMemoryTier: 5,
                    platform: "Windows10",
                    playFabTitleId: "20CA2",
                    storePlatform: "uwp.store",
                    type: "Windows10",
                },
                user: {
                    language: "en",
                    regionCode: "US",
                    languageCode: "en-US",
                    tokenType: "PlayFab",
                    token: playFab.sessionTicket,
                },
            }),
        });
        if (!response.isSuccess()) {
            let code: string | undefined;
            let message = response.body.slice(0, 200) || "session start refused";
            try {
                const json = JsonReader.parse(response.body, "error");
                code = json.optionalString("code") ?? json.optionalString("error");
                message = json.optionalString("message") ?? json.optionalString("errorMessage") ?? message;
            } catch {
                // Not JSON
            }
            throw new AuthServiceError(MinecraftSessionClient.SERVICE, response.status, code, message);
        }
        const result = JsonReader.parse(response.body, `${MinecraftSessionClient.SERVICE} response`).object("result");
        return new MinecraftSession(result.string("authorizationHeader"), result.isoTime("validUntil"));
    }
}
