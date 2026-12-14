import { JsonFormatError } from "../util/JsonFormatError.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import type { EncryptedStateStore } from "../storage/EncryptedStateStore.ts";
import { StoredStateError } from "../storage/StoredStateError.ts";
import { AuthServiceError } from "./AuthServiceError.ts";
import { AuthState } from "./AuthState.ts";
import { Credentials } from "./Credentials.ts";
import type { MinecraftSessionClient } from "./minecraft/MinecraftSessionClient.ts";
import type { DeviceCodeLogin } from "./msa/DeviceCodeLogin.ts";
import type { MsaClient } from "./msa/MsaClient.ts";
import type { MsaToken } from "./msa/MsaToken.ts";
import type { PlayFabClient } from "./playfab/PlayFabClient.ts";
import { XboxAuthClient } from "./xbox/XboxAuthClient.ts";
import { XboxErrorCodes } from "./xbox/XboxErrorCodes.ts";
import type { XboxProfileClient } from "./xbox/XboxProfileClient.ts";

/** The services AuthManager talks to. */
export interface AuthClients {
    msa: MsaClient;
    login: DeviceCodeLogin;
    xbox: XboxAuthClient;
    profile: XboxProfileClient;
    playFab: PlayFabClient;
    minecraft: MinecraftSessionClient;
}

/**
 * Keeps the account signed in: Microsoft account → Xbox device token → SISU (user and title tokens) → XSTS for Xbox
 * Live and PlayFab → profile → PlayFab → Minecraft session. Each token is renewed {@link AuthManager.REFRESH_MARGIN_MS}
 * before it expires, and everything is stored encrypted between restarts.
 */
export class AuthManager {
    static readonly STATE_KEY = "auth";
    /** Renew tokens this long before they expire. */
    static readonly REFRESH_MARGIN_MS = 10 * 60_000;

    private state?: AuthState;
    private pending?: Promise<Credentials>;

    /**
     * @param deviceId From {@link SecretKeys.getDeviceId}
     * @param onLoadError Told when stored tokens couldn't be read; the account then signs in again
     */
    constructor(
        private readonly clients: AuthClients,
        private readonly store: EncryptedStateStore,
        private readonly scheduler: Scheduler,
        private readonly deviceId: string,
        private readonly onLoadError: (error: Error) => void = () => {},
    ) {}

    /**
     * Valid credentials, signing in or renewing what's needed. Calls while one is running share it. May wait for the
     * owner to enter a device code.
     *
     * @param gameVersion The server's version, for the Minecraft session
     */
    getCredentials(gameVersion: string): Promise<Credentials> {
        this.pending ??= this.update(gameVersion).finally(() => (this.pending = undefined));
        return this.pending;
    }

    /** Forgets the account, so the next call signs in again. */
    signOut(): void {
        this.state = new AuthState();
        this.store.delete(AuthManager.STATE_KEY);
    }

    private async update(gameVersion: string): Promise<Credentials> {
        const state = (this.state ??= this.load());
        try {
            return await this.renew(state, gameVersion);
        } catch (error) {
            if (error instanceof AuthServiceError && XboxErrorCodes.isStaleToken(error.code)) {
                // A cached Xbox token was rejected before its expiry: get all of them again, once
                state.clearXbox();
                return await this.renew(state, gameVersion);
            }
            throw error;
        }
    }

    private async renew(state: AuthState, gameVersion: string): Promise<Credentials> {
        const c = this.clients;
        const msa = await this.renewMsa(state);

        if (!state.device || this.expiring(state.device.expiresAt)) {
            state.device = await c.xbox.authenticateDevice(this.deviceId);
        }
        if (!state.user || !state.title || this.expiring(Math.min(state.user.expiresAt, state.title.expiresAt))) {
            const sisu = await c.xbox.authorizeSisu(msa.accessToken, state.device);
            state.user = sisu.user;
            state.title = sisu.title;
        }
        if (!state.xboxLive || this.expiring(state.xboxLive.expiresAt)) {
            state.xboxLive = await c.xbox.authorizeXsts(XboxAuthClient.XBOX_LIVE_RELYING_PARTY, state.device, state.user, state.title);
        }
        if (!state.playFabXsts || this.expiring(state.playFabXsts.expiresAt)) {
            state.playFabXsts = await c.xbox.authorizeXsts(XboxAuthClient.PLAYFAB_RELYING_PARTY, state.device, state.user, state.title);
        }
        state.profile ??= await c.profile.getProfile(state.xboxLive);
        if (!state.playFab || this.expiring(state.playFab.expiresAt)) {
            state.playFab = await c.playFab.loginWithXbox(state.playFabXsts);
        }
        if (!state.minecraft || this.expiring(state.minecraft.expiresAt) || state.minecraftVersion !== gameVersion) {
            state.minecraft = await c.minecraft.start(state.playFab, this.deviceId, gameVersion);
            state.minecraftVersion = gameVersion;
        }
        this.save(state);
        return new Credentials(state.profile, state.xboxLive, state.minecraft, state.device);
    }

    /** Makes sure there is a usable Microsoft token, signing in when there's none or it was revoked. */
    private async renewMsa(state: AuthState): Promise<MsaToken> {
        if (state.msa && this.expiring(state.msa.expiresAt)) {
            try {
                state.msa = await this.clients.msa.refresh(state.msa);
                this.save(state);
            } catch (error) {
                if (!(error instanceof AuthServiceError && error.isInvalidGrant())) {
                    throw error;
                }
                // Revoked or expired for good: everything that came from it is useless too
                state.clearAll();
            }
        }
        if (!state.msa) {
            state.msa = await this.clients.login.login();
            this.save(state);
        }
        return state.msa;
    }

    private expiring(expiresAt: number): boolean {
        return expiresAt - this.scheduler.now() < AuthManager.REFRESH_MARGIN_MS;
    }

    private load(): AuthState {
        try {
            const stored = this.store.read(AuthManager.STATE_KEY);
            return stored === undefined ? new AuthState() : AuthState.fromJSON(stored);
        } catch (error) {
            if (error instanceof StoredStateError || error instanceof JsonFormatError) {
                this.onLoadError(error);
                return new AuthState();
            }
            throw error;
        }
    }

    private save(state: AuthState): void {
        this.store.write(AuthManager.STATE_KEY, state.toJSON());
    }
}
