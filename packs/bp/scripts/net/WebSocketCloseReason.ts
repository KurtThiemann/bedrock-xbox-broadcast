/** Why a websocket closed. */
export enum WebSocketCloseReason {
    /** The server closed it, or the connection dropped. */
    Server = "server",
    /** We closed it. */
    Client = "client",
    /** The engine closed it because too much arrived in one tick. */
    TooLarge = "too-large",
}
