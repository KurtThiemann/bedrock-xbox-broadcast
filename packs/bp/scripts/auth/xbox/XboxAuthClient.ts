import type { HttpResponse } from "../../net/HttpResponse.ts";
import type { HttpTransport } from "../../net/HttpTransport.ts";
import { JsonReader } from "../../util/JsonReader.ts";
import { AuthServiceError } from "../AuthServiceError.ts";
import { MsaClient } from "../msa/MsaClient.ts";
import type { SisuTokens } from "./SisuTokens.ts";
import type { XboxClock } from "./XboxClock.ts";
import { XboxErrorCodes } from "./XboxErrorCodes.ts";
import type { XboxRequestSigner } from "./XboxRequestSigner.ts";
import { XboxToken } from "./XboxToken.ts";
import { XstsToken } from "./XstsToken.ts";

/** Xbox Live authentication: device token, SISU and XSTS, as the Bedrock Android app. */
export class XboxAuthClient {
    static readonly DEVICE_URL = "https://device.auth.xboxlive.com/device/authenticate";
    static readonly SISU_URL = "https://sisu.xboxlive.com/authorize";
    static readonly XSTS_URL = "https://xsts.auth.xboxlive.com/xsts/authorize";

    static readonly XBOX_LIVE_RELYING_PARTY = "http://xboxlive.com";
    static readonly PLAYFAB_RELYING_PARTY = "https://b980a380.minecraft.playfabapi.com/";
    static readonly MULTIPLAYER_RELYING_PARTY = "https://multiplayer.minecraft.net/";
    private static readonly SERVICE = "Xbox Live";

    constructor(
        private readonly transport: HttpTransport,
        private readonly signer: XboxRequestSigner,
        private readonly clock: XboxClock,
    ) {}

    /** @param deviceId A UUID, sent as `{uuid}` */
    async authenticateDevice(deviceId: string): Promise<XboxToken> {
        const json = await this.sendSigned(XboxAuthClient.DEVICE_URL, {
            Properties: {
                DeviceType: "Android",
                Id: `{${deviceId}}`,
                AuthMethod: "ProofOfPossession",
                ProofKey: this.signer.getProofKey(),
            },
            RelyingParty: "http://auth.xboxlive.com",
            TokenType: "JWT",
        }, { "x-xbl-contract-version": "1" });
        return XboxToken.fromResponse(json);
    }

    async authorizeSisu(msaAccessToken: string, deviceToken: XboxToken): Promise<SisuTokens> {
        const json = await this.sendSigned(XboxAuthClient.SISU_URL, {
            Sandbox: "RETAIL",
            UseModernGamertag: true,
            AppId: MsaClient.CLIENT_ID,
            AccessToken: `t=${msaAccessToken}`,
            DeviceToken: deviceToken.token,
            ProofKey: this.signer.getProofKey(),
            RelyingParty: XboxAuthClient.MULTIPLAYER_RELYING_PARTY,
        }, {});
        return {
            user: XboxToken.fromResponse(json.object("UserToken")),
            title: XboxToken.fromResponse(json.object("TitleToken")),
            authorization: XstsToken.fromResponse(json.object("AuthorizationToken")),
        };
    }

    async authorizeXsts(relyingParty: string, device: XboxToken, user: XboxToken, title: XboxToken): Promise<XstsToken> {
        const response = await this.transport.send({
            method: "POST",
            url: XboxAuthClient.XSTS_URL,
            headers: { "Content-Type": "application/json", Accept: "application/json", "x-xbl-contract-version": "1" },
            body: JSON.stringify({
                Properties: { SandboxId: "RETAIL", DeviceToken: device.token, UserTokens: [user.token], TitleToken: title.token },
                RelyingParty: relyingParty,
                TokenType: "JWT",
            }),
        });
        return XstsToken.fromResponse(XboxAuthClient.read(response));
    }

    /**
     * Sends a signed POST. If it is refused and the clock was corrected by the response, the signature's timestamp
     * was off: sign again and retry once.
     */
    private async sendSigned(url: string, body: object, headers: Record<string, string>): Promise<JsonReader> {
        const text = JSON.stringify(body);
        for (let attempt = 0; ; attempt++) {
            const offset = this.clock.getOffset();
            const response = await this.transport.send({
                method: "POST",
                url,
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json",
                    ...headers,
                    Signature: this.signer.sign("POST", url, "", text, this.clock.now()),
                },
                body: text,
            });
            if (response.isSuccess() || attempt > 0 || this.clock.getOffset() === offset) {
                return XboxAuthClient.read(response);
            }
        }
    }

    /** @throws AuthServiceError with the `XErr` name as its code */
    static read(response: HttpResponse): JsonReader {
        if (response.isSuccess()) {
            return JsonReader.parse(response.body, `${XboxAuthClient.SERVICE} response`);
        }
        let xErr = Number(response.getHeader("x-err") ?? Number.NaN);
        if (Number.isNaN(xErr)) {
            try {
                xErr = JsonReader.parse(response.body, "error").optionalNumber("XErr") ?? Number.NaN;
            } catch {
                // No body
            }
        }
        if (Number.isNaN(xErr)) {
            throw new AuthServiceError(XboxAuthClient.SERVICE, response.status, undefined, response.body.slice(0, 200) || "request refused");
        }
        throw new AuthServiceError(XboxAuthClient.SERVICE, response.status, XboxErrorCodes.name(xErr), XboxErrorCodes.message(xErr));
    }
}
