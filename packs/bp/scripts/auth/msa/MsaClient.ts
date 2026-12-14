import type { HttpResponse } from "../../net/HttpResponse.ts";
import type { HttpTransport } from "../../net/HttpTransport.ts";
import { JsonReader } from "../../util/JsonReader.ts";
import type { Scheduler } from "../../util/Scheduler.ts";
import { UrlEncoding } from "../../util/UrlEncoding.ts";
import { AuthServiceError } from "../AuthServiceError.ts";
import { MsaDeviceCode } from "./MsaDeviceCode.ts";
import { MsaToken } from "./MsaToken.ts";

/** Microsoft account OAuth on login.live.com, as the Minecraft Bedrock Android app. */
export class MsaClient {
    static readonly CLIENT_ID = "0000000048183522";
    static readonly SCOPE = "service::user.auth.xboxlive.com::MBI_SSL";
    static readonly DEVICE_CODE_URL = "https://login.live.com/oauth20_connect.srf";
    static readonly TOKEN_URL = "https://login.live.com/oauth20_token.srf";
    private static readonly SERVICE = "Microsoft account";

    constructor(
        private readonly transport: HttpTransport,
        private readonly scheduler: Scheduler,
    ) {}

    async requestDeviceCode(): Promise<MsaDeviceCode> {
        const json = await this.post(MsaClient.DEVICE_CODE_URL, {
            client_id: MsaClient.CLIENT_ID,
            scope: MsaClient.SCOPE,
            response_type: "device_code",
        });
        return new MsaDeviceCode(
            json.string("device_code"),
            json.string("user_code"),
            json.string("verification_uri"),
            json.number("interval") * 1000,
            this.scheduler.now() + json.number("expires_in") * 1000,
        );
    }

    /**
     * Asks whether the code was entered yet.
     *
     * @returns The token, or undefined while the user hasn't finished (`authorization_pending`)
     * @throws AuthServiceError e.g. `slow_down`, `expired_token` or `authorization_declined`
     */
    async pollDeviceCode(code: MsaDeviceCode): Promise<MsaToken | undefined> {
        try {
            return await this.requestToken({
                client_id: MsaClient.CLIENT_ID,
                grant_type: "device_code",
                device_code: code.deviceCode,
            });
        } catch (error) {
            if (error instanceof AuthServiceError && error.code === "authorization_pending") {
                return undefined;
            }
            throw error;
        }
    }

    /** @throws AuthServiceError with `invalid_grant` when the account must sign in again */
    refresh(token: MsaToken): Promise<MsaToken> {
        return this.requestToken({
            client_id: MsaClient.CLIENT_ID,
            scope: MsaClient.SCOPE,
            grant_type: "refresh_token",
            refresh_token: token.refreshToken,
        }, token.refreshToken);
    }

    private async requestToken(params: Record<string, string>, previousRefreshToken?: string): Promise<MsaToken> {
        const json = await this.post(MsaClient.TOKEN_URL, params);
        const refreshToken = json.optionalString("refresh_token") ?? previousRefreshToken;
        if (refreshToken === undefined) {
            throw new AuthServiceError(MsaClient.SERVICE, 200, undefined, "No refresh token in the response");
        }
        return new MsaToken(json.string("access_token"), refreshToken, this.scheduler.now() + json.number("expires_in") * 1000);
    }

    private async post(url: string, params: Record<string, string>): Promise<JsonReader> {
        const response = await this.transport.send({
            method: "POST",
            url,
            headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
            body: UrlEncoding.encodeParams(params),
        });
        return MsaClient.read(response);
    }

    private static read(response: HttpResponse): JsonReader {
        if (response.isSuccess()) {
            return JsonReader.parse(response.body, `${MsaClient.SERVICE} response`);
        }
        let code: string | undefined;
        let message = response.body.slice(0, 200) || "request failed";
        try {
            const json = JsonReader.parse(response.body, "error");
            code = json.optionalString("error");
            message = json.optionalString("error_description") ?? code ?? message;
        } catch {
            // Not JSON: keep the raw text
        }
        throw new AuthServiceError(MsaClient.SERVICE, response.status, code, message);
    }
}
