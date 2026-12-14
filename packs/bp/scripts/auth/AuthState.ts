import { JsonReader } from "../util/JsonReader.ts";
import { MinecraftSession } from "./minecraft/MinecraftSession.ts";
import { MsaToken } from "./msa/MsaToken.ts";
import { PlayFabSession } from "./playfab/PlayFabSession.ts";
import { XboxProfile } from "./xbox/XboxProfile.ts";
import { XboxToken } from "./xbox/XboxToken.ts";
import { XstsToken } from "./xbox/XstsToken.ts";

/** Every token of the signed-in account, as stored between restarts. Anything missing is obtained again. */
export class AuthState {
    msa?: MsaToken;
    device?: XboxToken;
    user?: XboxToken;
    title?: XboxToken;
    xboxLive?: XstsToken;
    playFabXsts?: XstsToken;
    profile?: XboxProfile;
    playFab?: PlayFabSession;
    minecraft?: MinecraftSession;
    /** The game version the Minecraft session was started for. */
    minecraftVersion?: string;

    /** Drops everything: the account has to sign in again. */
    clearAll(): void {
        this.msa = this.profile = this.playFab = this.minecraft = this.minecraftVersion = undefined;
        this.clearXbox();
    }

    /** Drops the Xbox tokens, e.g. when Xbox Live says one of them is no longer valid. */
    clearXbox(): void {
        this.device = this.user = this.title = this.xboxLive = this.playFabXsts = undefined;
    }

    toJSON(): object {
        return {
            msa: this.msa,
            device: this.device,
            user: this.user,
            title: this.title,
            xboxLive: this.xboxLive,
            playFabXsts: this.playFabXsts,
            profile: this.profile,
            playFab: this.playFab,
            minecraft: this.minecraft,
            minecraftVersion: this.minecraftVersion,
        };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): AuthState {
        const json = JsonReader.of(value, "auth");
        const raw = value as Record<string, unknown>;
        const state = new AuthState();
        state.msa = json.has("msa") ? MsaToken.fromJSON(raw.msa) : undefined;
        state.device = json.has("device") ? XboxToken.fromJSON(raw.device) : undefined;
        state.user = json.has("user") ? XboxToken.fromJSON(raw.user) : undefined;
        state.title = json.has("title") ? XboxToken.fromJSON(raw.title) : undefined;
        state.xboxLive = json.has("xboxLive") ? XstsToken.fromJSON(raw.xboxLive) : undefined;
        state.playFabXsts = json.has("playFabXsts") ? XstsToken.fromJSON(raw.playFabXsts) : undefined;
        state.profile = json.has("profile") ? XboxProfile.fromJSON(raw.profile) : undefined;
        state.playFab = json.has("playFab") ? PlayFabSession.fromJSON(raw.playFab) : undefined;
        state.minecraft = json.has("minecraft") ? MinecraftSession.fromJSON(raw.minecraft) : undefined;
        state.minecraftVersion = json.optionalString("minecraftVersion");
        return state;
    }
}
