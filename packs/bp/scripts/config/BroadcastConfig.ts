import { RemoteTarget } from "../remote/RemoteTarget.ts";
import { ConfigError } from "./ConfigError.ts";
import type { VariableSource } from "./VariableSource.ts";

/**
 * The addon's configuration. Variable names follow MCXboxBroadcast's config
 * (`session.remote-address`, `session.remote-port`).
 */
export class BroadcastConfig {
    static readonly REMOTE_ADDRESS = "remote-address";
    static readonly REMOTE_PORT = "remote-port";
    static readonly SECRET = "broadcast-secret";
    static readonly UPDATE_INTERVAL = "update-interval";
    static readonly AUTO_FRIEND = "auto-friend";
    static readonly FRIEND_EXPIRY_DAYS = "friend-expiry-days";
    /**
     * This pack's own config folder (`config/<script module uuid>/`). When it exists, BDS reads the pack's
     * `variables.json` and `permissions.json` only from there, not from `config/default/`.
     */
    static readonly CONFIG_DIRECTORY = "config/acae1133-7d7a-4f6d-8e66-2e6da5cd376a/";
    /** Seconds between session updates, as in MCXboxBroadcast. */
    static readonly DEFAULT_UPDATE_INTERVAL = 30;
    static readonly MIN_UPDATE_INTERVAL = 20;

    /** Characters the secret needs at least. `openssl rand -base64 32` gives 44. */
    static readonly MIN_SECRET_LENGTH = 32;

    /** What `auto` means: this BDS on its default port, like the standalone MCXboxBroadcast. */
    static readonly DEFAULT_REMOTE_ADDRESS = "127.0.0.1";
    static readonly DEFAULT_REMOTE_PORT = 19132;

    constructor(private readonly source: VariableSource) {}

    /**
     * The server to ping and relay joins to, from `remote-address` and `remote-port`.
     * Unset or `auto` picks the default.
     *
     * @throws ConfigError if a value is set but invalid
     */
    getRemoteTarget(): RemoteTarget {
        return new RemoteTarget(this.getRemoteAddress(), this.getRemotePort());
    }

    getRemoteAddress(): string {
        const value = this.source.get(BroadcastConfig.REMOTE_ADDRESS);
        if (BroadcastConfig.isAuto(value)) {
            return BroadcastConfig.DEFAULT_REMOTE_ADDRESS;
        }
        if (typeof value !== "string") {
            throw new ConfigError(`${BroadcastConfig.REMOTE_ADDRESS} must be a string, got ${JSON.stringify(value)}`);
        }
        // Accept "[::1]" as well as "::1"
        const host = value.trim().replace(/^\[(.*)\]$/, "$1");
        if (host === "" || /[\s/?#@]/.test(host)) {
            throw new ConfigError(`${BroadcastConfig.REMOTE_ADDRESS} is not a valid host: ${JSON.stringify(value)}`);
        }
        return host;
    }

    getRemotePort(): number {
        const value = this.source.get(BroadcastConfig.REMOTE_PORT);
        if (BroadcastConfig.isAuto(value)) {
            return BroadcastConfig.DEFAULT_REMOTE_PORT;
        }
        const port = typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
        if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
            throw new ConfigError(
                `${BroadcastConfig.REMOTE_PORT} must be "auto" or a port from 1 to 65535, got ${JSON.stringify(value)}`,
            );
        }
        return port;
    }

    /**
     * Seconds between pinging the server and updating the session, from `update-interval`. Unset means 30.
     *
     * @throws ConfigError if it isn't a whole number of at least 20
     */
    getUpdateInterval(): number {
        const value = this.source.get(BroadcastConfig.UPDATE_INTERVAL);
        if (value === undefined || value === null) {
            return BroadcastConfig.DEFAULT_UPDATE_INTERVAL;
        }
        const seconds = typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
        if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < BroadcastConfig.MIN_UPDATE_INTERVAL) {
            throw new ConfigError(
                `${BroadcastConfig.UPDATE_INTERVAL} must be a whole number of seconds, at least ${BroadcastConfig.MIN_UPDATE_INTERVAL}, got ${JSON.stringify(value)}`,
            );
        }
        return seconds;
    }

    /**
     * Whether to accept friend requests, from `auto-friend`. Unset means yes.
     *
     * @throws ConfigError unless it is true or false
     */
    getAutoFriend(): boolean {
        const value = this.source.get(BroadcastConfig.AUTO_FRIEND);
        if (value === undefined || value === null) {
            return true;
        }
        const text = typeof value === "string" ? value.trim().toLowerCase() : value;
        if (text === true || text === "true") {
            return true;
        }
        if (text === false || text === "false") {
            return false;
        }
        throw new ConfigError(`${BroadcastConfig.AUTO_FRIEND} must be true or false, got ${JSON.stringify(value)}`);
    }

    /**
     * Days without joining after which a friend is removed, from `friend-expiry-days`. Unset or 0 turns it off.
     *
     * @returns undefined when off
     * @throws ConfigError unless it is a whole number of days
     */
    getFriendExpiryDays(): number | undefined {
        const value = this.source.get(BroadcastConfig.FRIEND_EXPIRY_DAYS);
        if (value === undefined || value === null) {
            return undefined;
        }
        const days = typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
        if (typeof days !== "number" || !Number.isInteger(days) || days < 0) {
            throw new ConfigError(`${BroadcastConfig.FRIEND_EXPIRY_DAYS} must be a whole number of days (0 for off), got ${JSON.stringify(value)}`);
        }
        return days === 0 ? undefined : days;
    }

    /**
     * The secret all keys are derived from, from `broadcast-secret`. Surrounding whitespace is ignored.
     *
     * @throws ConfigError if it isn't set or is too short
     */
    getSecret(): string {
        const value = this.source.get(BroadcastConfig.SECRET);
        const help =
            `Generate one with \`openssl rand -base64 32\` and set it as "${BroadcastConfig.SECRET}" in ` +
            `${BroadcastConfig.CONFIG_DIRECTORY}variables.json (see the README).`;
        if (value === undefined || value === null) {
            throw new ConfigError(`${BroadcastConfig.SECRET} is not set. ${help}`);
        }
        if (typeof value !== "string") {
            throw new ConfigError(`${BroadcastConfig.SECRET} must be a string. ${help}`);
        }
        const secret = value.trim();
        if (secret.length < BroadcastConfig.MIN_SECRET_LENGTH) {
            throw new ConfigError(
                `${BroadcastConfig.SECRET} must be at least ${BroadcastConfig.MIN_SECRET_LENGTH} characters, got ${secret.length}. ${help}`,
            );
        }
        return secret;
    }

    private static isAuto(value: unknown): boolean {
        return (
            value === undefined || value === null || (typeof value === "string" && value.trim().toLowerCase() === "auto")
        );
    }
}
