import { AuthFactory } from "../../scripts/auth/AuthFactory.ts";
import type { AuthManager } from "../../scripts/auth/AuthManager.ts";
import { MinecraftSessionClient } from "../../scripts/auth/minecraft/MinecraftSessionClient.ts";
import { MsaClient } from "../../scripts/auth/msa/MsaClient.ts";
import type { MsaDeviceCode } from "../../scripts/auth/msa/MsaDeviceCode.ts";
import { PlayFabClient } from "../../scripts/auth/playfab/PlayFabClient.ts";
import { XboxAuthClient } from "../../scripts/auth/xbox/XboxAuthClient.ts";
import { XboxProfileClient } from "../../scripts/auth/xbox/XboxProfileClient.ts";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { P256SigningKey } from "../../scripts/crypto/P256SigningKey.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { EncryptedStateStore } from "../../scripts/storage/EncryptedStateStore.ts";
import { Base64 } from "../../scripts/util/Base64.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { Utf8 } from "../../scripts/util/Utf8.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { MemoryPropertyStorage } from "../util/MemoryPropertyStorage.ts";
import { TestBytes } from "../util/TestBytes.ts";

/**
 * Microsoft, Xbox, PlayFab and Minecraft services in one fake transport, answering with the response shapes
 * MinecraftAuth parses. The clock starts at 2027-01-15T08:00:00Z; tokens last as in {@link FakeAuthBackend.LIFETIMES}.
 */
export class FakeAuthBackend {
    static readonly DEVICE_ID = "5016a131-ef84-4376-b21b-87971385b55d";
    static readonly HOUR = 3_600_000;
    static readonly LIFETIMES = { msa: 24, device: 14 * 24, user: 16, title: 16, xsts: 16, playFab: 24, minecraft: 2 };

    readonly scheduler = new FakeScheduler(1_800_000_000_000);
    readonly transport = new FakeHttpTransport();
    readonly storage = new MemoryPropertyStorage();
    readonly codesShown: string[] = [];
    /** Requests per service, keyed by URL. */
    readonly counts = new Map<string, number>();
    /** Answers to use instead of the normal one, once each, keyed by URL. */
    readonly overrides = new Map<string, HttpResponse[]>();
    /** A sequence number per issued token, so tokens differ. */
    private issued = 0;

    constructor() {
        const h = FakeAuthBackend.HOUR;
        const L = FakeAuthBackend.LIFETIMES;
        this.route(MsaClient.DEVICE_CODE_URL, () => ({ device_code: "DC", user_code: "CODE1234", verification_uri: "https://www.microsoft.com/link", interval: 5, expires_in: 900 }));
        this.route(MsaClient.TOKEN_URL, () => ({ token_type: "bearer", expires_in: L.msa * 3600, access_token: this.next("msa-access"), refresh_token: this.next("msa-refresh") }));
        this.route(XboxAuthClient.DEVICE_URL, () => ({ NotAfter: this.iso(L.device * h), Token: this.next("device"), DisplayClaims: { xdi: { did: "F700000000000001", dcs: "0" } } }));
        this.route(XboxAuthClient.SISU_URL, () => ({
            DeviceToken: "ignored",
            UserToken: { NotAfter: this.iso(L.user * h), Token: this.next("user"), DisplayClaims: { xui: [{ uhs: "1111" }] } },
            TitleToken: { NotAfter: this.iso(L.title * h), Token: this.next("title"), DisplayClaims: { xti: { tid: "1739947436" } } },
            AuthorizationToken: { NotAfter: this.iso(L.xsts * h), Token: this.next("multiplayer"), DisplayClaims: { xui: [{ uhs: "1111", gtg: "AltAccount" }] } },
            Sandbox: "RETAIL",
        }));
        this.transport.on("POST", XboxAuthClient.XSTS_URL, (request) => {
            this.count(XboxAuthClient.XSTS_URL);
            const relyingParty = (JSON.parse(request.body ?? "{}") as { RelyingParty: string }).RelyingParty;
            const override = this.overrides.get(relyingParty)?.shift();
            return override ?? FakeHttpTransport.json(200, {
                NotAfter: this.iso(L.xsts * h),
                Token: this.next(relyingParty === XboxAuthClient.XBOX_LIVE_RELYING_PARTY ? "xbl" : "pfxsts"),
                DisplayClaims: { xui: [{ uhs: "2222" }] },
            });
        });
        this.route(XboxProfileClient.URL, () => ({ profileUsers: [{ id: "2535400000000001", settings: [{ id: "Gamertag", value: "AltAccount" }] }] }), "GET");
        this.route(PlayFabClient.LOGIN_URL, () => ({
            code: 200,
            status: "OK",
            data: { SessionTicket: this.next("ticket"), PlayFabId: "A1B2", EntityToken: { EntityToken: "e", TokenExpiration: this.iso(L.playFab * h), Entity: { Id: "x", Type: "title_player_account" } } },
        }));
        this.route(MinecraftSessionClient.URL, () => ({
            result: { authorizationHeader: `MCToken ${FakeAuthBackend.jwt({ pmid: "pmid-1", n: this.next("mc") })}`, validUntil: this.iso(L.minecraft * h) },
        }));
    }

    /** A complete AuthManager on this backend. */
    createManager(onLoadError?: (error: Error) => void): AuthManager {
        return AuthFactory.create({
            transport: this.transport,
            scheduler: this.scheduler,
            store: new EncryptedStateStore(this.storage, TestBytes.filler(32, 3), new DeterministicRandom(TestBytes.filler(32, 4))),
            deviceKey: new P256SigningKey(Hex.decode("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721")),
            deviceId: FakeAuthBackend.DEVICE_ID,
            prompt: { showCode: (code: MsaDeviceCode) => this.codesShown.push(code.userCode), signedIn: () => {} },
            onLoadError,
        });
    }

    /** How many requests went to `url` since the last reset. */
    countOf(url: string): number {
        return this.counts.get(url) ?? 0;
    }

    resetCounts(): void {
        this.counts.clear();
    }

    /** An unsigned JWT with these claims. */
    static jwt(claims: object): string {
        const encode = (value: object) => Base64.encodeUrl(Utf8.encode(JSON.stringify(value)));
        return `${encode({ alg: "ES384", typ: "JWT" })}.${encode(claims)}.c2ln`;
    }

    private route(url: string, body: () => object, method = "POST"): void {
        this.transport.on(method, url, () => {
            this.count(url);
            return this.overrides.get(url)?.shift() ?? FakeHttpTransport.json(200, body());
        });
    }

    private count(url: string): void {
        this.counts.set(url, this.countOf(url) + 1);
    }

    private next(prefix: string): string {
        return `${prefix}-${++this.issued}`;
    }

    private iso(fromNowMs: number): string {
        // 7 fractional digits, as Xbox sends them
        return new Date(this.scheduler.now() + fromNowMs).toISOString().replace("Z", "0000Z");
    }
}
