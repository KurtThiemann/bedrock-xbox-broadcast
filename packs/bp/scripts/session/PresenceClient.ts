import { XboxAuthClient } from "../auth/xbox/XboxAuthClient.ts";
import type { HttpTransport } from "../net/HttpTransport.ts";

/** Marks the account as online in Minecraft, which friends need to see its session, and reads its privacy setting. */
export class PresenceClient {
    static readonly PRIVACY_URL = "https://privacy.xboxlive.com/users/me/privacy/settings";
    /** Seconds until the next heartbeat when the service doesn't say. */
    static readonly DEFAULT_HEARTBEAT = 300;

    constructor(private readonly transport: HttpTransport) {}

    static getPresenceUrl(xuid: string): string {
        return `https://userpresence.xboxlive.com/users/xuid(${xuid})/devices/current/titles/current`;
    }

    /**
     * @param authorization `XBL3.0 x=…` header
     * @returns Seconds until the next heartbeat is due (`X-Heartbeat-After`)
     * @throws AuthServiceError if the service refuses it
     */
    async setActive(xuid: string, authorization: string): Promise<number> {
        const response = await this.transport.send({
            method: "POST",
            url: PresenceClient.getPresenceUrl(xuid),
            headers: { Authorization: authorization, "x-xbl-contract-version": "3", "Content-Type": "application/json" },
            body: '{"state":"active"}',
        });
        if (!response.isSuccess()) {
            XboxAuthClient.read(response);
        }
        const after = Number(response.getHeader("x-heartbeat-after"));
        return Number.isInteger(after) && after > 0 ? after : PresenceClient.DEFAULT_HEARTBEAT;
    }

    /**
     * Whether "Others can see if you're online" allows anyone to. When it is "Only me", friends don't see the session.
     *
     * @returns undefined if the setting couldn't be read
     */
    async isPresenceVisible(authorization: string): Promise<boolean | undefined> {
        try {
            const response = await this.transport.send({
                method: "GET",
                url: PresenceClient.PRIVACY_URL,
                headers: { Authorization: authorization, "x-xbl-contract-version": "2", Accept: "application/json" },
            });
            const setting = XboxAuthClient.read(response)
                .objects("settings")
                .find((s) => s.optionalString("setting") === "SharePresence");
            const value = setting?.optionalString("value");
            return value === undefined ? undefined : value !== "Blocked";
        } catch {
            return undefined;
        }
    }
}
