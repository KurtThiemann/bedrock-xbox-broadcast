import { XboxAuthClient } from "../auth/xbox/XboxAuthClient.ts";
import type { HttpResponse } from "../net/HttpResponse.ts";
import type { HttpTransport } from "../net/HttpTransport.ts";
import { JsonReader } from "../util/JsonReader.ts";
import type { FriendOutcome } from "./FriendOutcome.ts";
import { Person } from "./Person.ts";

/** Xbox Live's friends list and friend requests of the signed-in account. */
export class FriendClient {
    static readonly FRIENDS_URL = "https://peoplehub.xboxlive.com/users/me/people/friends";
    static readonly REQUESTS_URL = "https://peoplehub.xboxlive.com/users/me/people/friendrequests(received)";
    /** Seconds to wait after a 429 without `Retry-After`. */
    static readonly DEFAULT_RETRY_AFTER = 60;
    static readonly CODE_FORBIDDEN = 1011;
    static readonly CODE_LIST_FULL = 1028;
    static readonly CODE_PRIVACY = 1049;

    constructor(private readonly transport: HttpTransport) {}

    static getFriendUrl(xuid: string): string {
        return `https://social.xboxlive.com/users/me/people/friends/v2/xuid(${xuid})`;
    }

    /**
     * @param authorization `XBL3.0 x=…` header
     * @throws AuthServiceError if the service refuses it, JsonFormatError if the answer can't be read
     */
    async getFriendRequests(authorization: string): Promise<Person[]> {
        return this.getPeople(FriendClient.REQUESTS_URL, authorization);
    }

    async getFriends(authorization: string): Promise<Person[]> {
        return this.getPeople(FriendClient.FRIENDS_URL, authorization);
    }

    /** Accepts their friend request, or sends one if there is none. */
    async add(xuid: string, authorization: string): Promise<FriendOutcome> {
        const response = await this.transport.send({ method: "PUT", url: FriendClient.getFriendUrl(xuid), headers: { Authorization: authorization } });
        if (response.isSuccess()) {
            // `isFriend: false` means they hadn't asked, so this sent them a request; an empty 200 still worked
            let requested = false;
            try {
                requested = (JSON.parse(response.body) as { isFriend?: unknown } | null)?.isFriend === false;
            } catch {
                // No JSON body
            }
            return requested ? { kind: "requested" } : { kind: "done" };
        }
        return FriendClient.failure(response);
    }

    /** Removes a friend, or declines their request. */
    async remove(xuid: string, authorization: string): Promise<FriendOutcome> {
        const response = await this.transport.send({ method: "DELETE", url: FriendClient.getFriendUrl(xuid), headers: { Authorization: authorization } });
        return response.isSuccess() ? { kind: "done" } : FriendClient.failure(response);
    }

    private async getPeople(url: string, authorization: string): Promise<Person[]> {
        const response = await this.transport.send({
            method: "GET",
            url,
            headers: { Authorization: authorization, "x-xbl-contract-version": "7", "accept-language": "en-GB", Accept: "application/json" },
            timeout: 15,
        });
        // The service sometimes answers 200 with no body
        if (response.isSuccess() && response.body.trim() === "") {
            return [];
        }
        const json = XboxAuthClient.read(response);
        if (!json.has("people")) {
            return [];
        }
        return json.objects("people").map((person) => new Person(person.string("xuid"), person.optionalString("gamertag") ?? person.string("xuid")));
    }

    private static failure(response: HttpResponse): FriendOutcome {
        if (response.status === 429) {
            const seconds = Number(response.getHeader("retry-after"));
            return { kind: "rate-limited", retryAfterSeconds: Number.isFinite(seconds) && seconds >= 0 ? seconds : FriendClient.DEFAULT_RETRY_AFTER };
        }
        let code: number | undefined;
        try {
            code = JsonReader.parse(response.body, "error").optionalNumber("code");
        } catch {
            // No JSON body
        }
        if (code === FriendClient.CODE_LIST_FULL) {
            return { kind: "list-full" };
        }
        if (code === FriendClient.CODE_FORBIDDEN || code === FriendClient.CODE_PRIVACY) {
            return { kind: "refused", code };
        }
        const detail = response.body.replace(/[^ -~]/g, " ").trim().slice(0, 200);
        return { kind: "failed", message: `HTTP ${response.status}${detail ? `: ${detail}` : ""}` };
    }
}
