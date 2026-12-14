import { PingError } from "./PingError.ts";

/** What a server reports on `GET /v1/join`, its NetherNet HTTP signaling status. */
export class ServerStatus {
    constructor(
        /** The server name (server.properties `server-name`), shown as the session's host name. */
        readonly name: string,
        /** The network protocol version, which the session advertises. */
        readonly protocol: number,
        /** The game version, such as `1.26.70`, which the session advertises. */
        readonly version: string,
        /** The level name, shown as the session's world name. */
        readonly level: string,
        readonly players: number,
        readonly maxPlayers: number,
        /** 0 survival, 1 creative, 2 adventure. */
        readonly gameType: number,
        readonly editor: boolean,
        readonly hardcore: boolean,
    ) {}

    /**
     * Reads a status document. Fields other than `protocol` and `version` fall back to defaults.
     *
     * @param body The response body
     * @param source Where the body came from, for error messages
     * @throws PingError if it isn't a NetherNet status
     */
    static fromJson(body: string, source = "the server"): ServerStatus {
        let data: unknown;
        try {
            data = JSON.parse(body);
        } catch {
            throw new PingError(`${source} answered with something other than a NetherNet status: ${ServerStatus.preview(body)}`);
        }
        if (typeof data !== "object" || data === null || Array.isArray(data)) {
            throw new PingError(`${source} answered with something other than a NetherNet status: ${ServerStatus.preview(body)}`);
        }

        const info = data as Record<string, unknown>;
        // The session needs these to advertise the right game version, so a status without them is useless
        const protocol = info.protocol;
        const version = info.version;
        if (typeof protocol !== "number" || !Number.isInteger(protocol) || protocol <= 0) {
            throw new PingError(`${source} sent no valid protocol version: ${ServerStatus.preview(body)}`);
        }
        if (typeof version !== "string" || version === "") {
            throw new PingError(`${source} sent no valid game version: ${ServerStatus.preview(body)}`);
        }

        return new ServerStatus(
            ServerStatus.stringOr(info.name, ""),
            protocol,
            version,
            ServerStatus.stringOr(info.level, ""),
            ServerStatus.countOr(info.players, 0),
            ServerStatus.countOr(info.maxPlayers, 0),
            ServerStatus.countOr(info.gameType, 0),
            info.editor === true,
            info.hardcore === true,
        );
    }

    toString(): string {
        return (
            `"${this.name}" (${this.level}), ${this.version} protocol ${this.protocol}, ` +
            `${this.players}/${this.maxPlayers} players`
        );
    }

    private static stringOr(value: unknown, fallback: string): string {
        return typeof value === "string" ? value : fallback;
    }

    private static countOr(value: unknown, fallback: number): number {
        return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fallback;
    }

    private static preview(body: string): string {
        const text = body.trim();
        if (text === "") {
            return "(empty body)";
        }
        return JSON.stringify(text.length > 120 ? `${text.slice(0, 120)}…` : text);
    }
}
