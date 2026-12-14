import type { Credentials } from "../../scripts/auth/Credentials.ts";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { FriendClient } from "../../scripts/friends/FriendClient.ts";
import { FriendManager } from "../../scripts/friends/FriendManager.ts";
import { PlayerHistory } from "../../scripts/friends/PlayerHistory.ts";
import type { HttpRequestSpec } from "../../scripts/net/HttpTransport.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { EncryptedStateStore } from "../../scripts/storage/EncryptedStateStore.ts";
import { FakeAuthBackend } from "../auth/FakeAuthBackend.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { RecordingLogger } from "../util/RecordingLogger.ts";
import { TestBytes } from "../util/TestBytes.ts";

/** A friend change the fake service saw: `PUT 123` or `DELETE 123`. */
type Change = string;

/** Xbox Live's friends services on a `FakeAuthBackend`, with a signed-in account. */
export class FakeFriendService {
    static readonly FRIEND_URL = /^https:\/\/social\.xboxlive\.com\/users\/me\/people\/friends\/v2\/xuid\((\d+)\)$/;

    readonly auth = new FakeAuthBackend();
    readonly scheduler = this.auth.scheduler;
    readonly transport = this.auth.transport;
    readonly logger = new RecordingLogger();
    readonly client = new FriendClient(this.transport);
    readonly store = new EncryptedStateStore(this.auth.storage, TestBytes.filler(32, 7), new DeterministicRandom(TestBytes.filler(32, 8)));
    readonly history = new PlayerHistory(this.store, this.logger);
    /** Pending requests: xuid → gamertag */
    readonly requests = new Map<string, string>();
    readonly friends = new Map<string, string>();
    readonly changes: Change[] = [];
    /** Answers for the next PUT/DELETE, in order; when empty, the change succeeds */
    readonly answers: HttpResponse[] = [];
    private credentials?: Credentials;

    constructor() {
        const people = (map: Map<string, string>) => () =>
            FakeHttpTransport.json(200, { people: [...map].map(([xuid, gamertag]) => ({ xuid, gamertag, isFriend: map === this.friends })) });
        this.transport.on("GET", FriendClient.REQUESTS_URL, people(this.requests));
        this.transport.on("GET", FriendClient.FRIENDS_URL, people(this.friends));
        this.transport.on("PUT", FakeFriendService.FRIEND_URL, (request) => this.change(request));
        this.transport.on("DELETE", FakeFriendService.FRIEND_URL, (request) => this.change(request));
    }

    async signIn(): Promise<() => Promise<Credentials>> {
        const manager = this.auth.createManager();
        this.credentials = await manager.getCredentials("1.26.70");
        return () => manager.getCredentials("1.26.70");
    }

    async createManager(autoAccept = true): Promise<FriendManager> {
        return new FriendManager(this.client, this.scheduler, await this.signIn(), this.history, this.logger, autoAccept);
    }

    /** Requests to the friends services. */
    countRequests(method: string, url: string | RegExp): number {
        return this.transport.requests.filter((r) => r.method === method && (typeof url === "string" ? r.url === url : url.test(r.url))).length;
    }

    static error(status: number, code?: number, headers: Record<string, string> = {}): HttpResponse {
        return new HttpResponse(status, code === undefined ? "" : JSON.stringify({ code, description: "test" }), Object.entries(headers));
    }

    private change(request: HttpRequestSpec): HttpResponse {
        const xuid = FakeFriendService.FRIEND_URL.exec(request.url)![1]!;
        this.changes.push(`${request.method} ${xuid}`);
        const answer = this.answers.shift();
        if (answer !== undefined) {
            return answer;
        }
        if (request.method === "PUT") {
            const gamertag = this.requests.get(xuid);
            this.requests.delete(xuid);
            if (gamertag === undefined) {
                return FakeHttpTransport.json(200, { xuid, isFriend: false, friendRequestSent: true });
            }
            this.friends.set(xuid, gamertag);
            return FakeHttpTransport.json(200, { xuid, isFriend: true });
        }
        this.requests.delete(xuid);
        this.friends.delete(xuid);
        return new HttpResponse(204, "");
    }
}
