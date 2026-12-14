import { XboxAuthClient } from "../auth/xbox/XboxAuthClient.ts";
import type { HttpResponse } from "../net/HttpResponse.ts";
import type { HttpMethod, HttpTransport } from "../net/HttpTransport.ts";

/**
 * Xbox Live's multiplayer session directory: the `MinecraftLobby` session friends see, and the activity handle that
 * puts it in their Friends tab.
 */
export class SessionDirectoryClient {
    /** Minecraft's service config ID. */
    static readonly SCID = "4fc10100-5f7a-4470-899b-280835760c07";
    static readonly TEMPLATE = "MinecraftLobby";
    static readonly HANDLES_URL = "https://sessiondirectory.xboxlive.com/handles";
    static readonly CONTRACT_VERSION = "107";

    constructor(private readonly transport: HttpTransport) {}

    static getSessionUrl(sessionId: string): string {
        return `https://sessiondirectory.xboxlive.com/serviceconfigs/${SessionDirectoryClient.SCID}/sessionTemplates/${SessionDirectoryClient.TEMPLATE}/sessions/${sessionId}`;
    }

    /**
     * Creates or updates a session.
     *
     * @param authorization `XBL3.0 x=…` header
     * @returns The XUIDs of the session's members
     * @throws AuthServiceError if the service refuses it, JsonFormatError if the answer isn't a session
     */
    async putSession(sessionId: string, body: object, authorization: string): Promise<string[]> {
        const response = await this.send("PUT", SessionDirectoryClient.getSessionUrl(sessionId), authorization, body);
        return SessionDirectoryClient.readMembers(response);
    }

    /** @returns The XUIDs of the session's members */
    async getMembers(sessionId: string, authorization: string): Promise<string[]> {
        const response = await this.send("GET", SessionDirectoryClient.getSessionUrl(sessionId), authorization);
        return SessionDirectoryClient.readMembers(response);
    }

    /** Points the account's activity at the session, which shows it to friends. */
    async createHandle(sessionId: string, authorization: string): Promise<void> {
        const response = await this.send("POST", SessionDirectoryClient.HANDLES_URL, authorization, {
            version: 1,
            type: "activity",
            sessionRef: { scid: SessionDirectoryClient.SCID, templateName: SessionDirectoryClient.TEMPLATE, name: sessionId },
        });
        XboxAuthClient.read(response);
    }

    /** Closes a session that was rotated away from and hides it, so no one new joins or sees it. */
    async closeSession(sessionId: string, authorization: string): Promise<void> {
        const response = await this.send("PUT", SessionDirectoryClient.getSessionUrl(sessionId), authorization, {
            properties: {
                system: { joinRestriction: "followed", readRestriction: "followed", closed: true },
                custom: { BroadcastSetting: 1, Joinability: "invite_only" },
            },
        });
        XboxAuthClient.read(response);
    }

    private send(method: HttpMethod, url: string, authorization: string, body?: object): Promise<HttpResponse> {
        const headers: Record<string, string> = {
            Authorization: authorization,
            "x-xbl-contract-version": SessionDirectoryClient.CONTRACT_VERSION,
            Accept: "application/json",
        };
        if (body !== undefined) {
            headers["Content-Type"] = "application/json";
        }
        return this.transport.send({ method, url, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    }

    /** `members.<index>.constants.system.xuid` of a session document. */
    private static readMembers(response: HttpResponse): string[] {
        const session = XboxAuthClient.read(response);
        if (!session.has("members")) {
            return [];
        }
        const members = session.object("members");
        return members.keys().map((key) => members.object(key).object("constants").object("system").string("xuid"));
    }
}
