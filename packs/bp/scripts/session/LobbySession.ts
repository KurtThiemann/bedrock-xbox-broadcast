import type { DeterministicRandom } from "../crypto/DeterministicRandom.ts";
import type { ServerStatus } from "../remote/ServerStatus.ts";

/**
 * One `MinecraftLobby` session: who hosts it and where joins go. Builds the document the session directory stores,
 * in the shape the game reads (as MCXboxBroadcast sends it).
 */
export class LobbySession {
    /** `SupportedConnections[].ConnectionType` for NetherNet over JSON-RPC signaling. */
    static readonly CONNECTION_TYPE_JSON_RPC = 7;
    private static readonly GAME_MODES = ["Survival", "Creative", "Adventure"];

    constructor(
        /** A UUID, the session's name in the directory */
        readonly id: string,
        readonly xuid: string,
        /** The RTA connection ID; the session lives while it is connected */
        readonly connectionId: string,
        /** Our NetherNet network ID, a positive integer below 2^53 so JSON can carry it as a number */
        readonly netherNetId: number,
        /** The `pmid` of the MCToken, where signaling messages are delivered */
        readonly pmid: string,
        /** A UUID for the member's change subscription */
        readonly subscriptionId: string,
    ) {}

    /** The same session under another name, for rotating. */
    withId(id: string, subscriptionId: string): LobbySession {
        return new LobbySession(id, this.xuid, this.connectionId, this.netherNetId, this.pmid, subscriptionId);
    }

    /**
     * @param status What the server reports now
     * @param hostFallback Shown when the server has no name, e.g. the gamertag
     * @param nonces XUID to nonce, for members
     */
    createBody(status: ServerStatus, hostFallback: string, nonces: Readonly<Record<string, string>>): object {
        // The game hides the join button with 0 players, and shows a full server as unjoinable
        const players = Math.max(1, status.players);
        const maxPlayers = Math.max(status.maxPlayers, players + 1);
        const hostName = LobbySession.removeFormatting(status.name) || hostFallback;
        const worldName = LobbySession.removeFormatting(status.level) || hostName;
        return {
            members: {
                me: {
                    constants: { system: { xuid: this.xuid, initialize: true } },
                    properties: {
                        system: {
                            active: true,
                            connection: this.connectionId,
                            subscription: { id: this.subscriptionId, changeTypes: ["everything"] },
                        },
                    },
                },
            },
            properties: {
                system: { joinRestriction: "followed", readRestriction: "followed", closed: false },
                custom: {
                    BroadcastSetting: 3,
                    CrossPlayDisabled: false,
                    Joinability: "joinable_by_friends",
                    LanGame: false,
                    MaxMemberCount: maxPlayers,
                    MemberCount: players,
                    OnlineCrossPlatformGame: true,
                    SupportedConnections: [
                        {
                            ConnectionType: LobbySession.CONNECTION_TYPE_JSON_RPC,
                            HostIpAddress: "",
                            HostPort: 0,
                            NetherNetId: this.netherNetId,
                            PmsgId: this.pmid,
                        },
                    ],
                    TitleId: 0,
                    TransportLayer: 2,
                    levelId: "level",
                    hostName,
                    ownerId: this.xuid,
                    rakNetGUID: "",
                    worldName,
                    worldType: LobbySession.GAME_MODES[status.gameType] ?? "Survival",
                    protocol: status.protocol,
                    version: status.version,
                    isEditorWorld: status.editor,
                    isHardcore: status.hardcore,
                    nonces,
                },
            },
        };
    }

    /** A random NetherNet ID: a positive integer below 2^53, so JSON carries it as a number without BigInt. */
    static createNetherNetId(random: DeterministicRandom): number {
        const bytes = random.nextBytes(7);
        let id = bytes[0]! & 0x1f;
        for (let i = 1; i < 7; i++) {
            id = id * 256 + bytes[i]!;
        }
        return id === 0 ? 1 : id;
    }

    /** Strips `§x` formatting codes, which the Friends tab would show literally. */
    static removeFormatting(text: string): string {
        return text.replace(/§./g, "").trim();
    }
}
