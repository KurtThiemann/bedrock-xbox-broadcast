/** A websocket couldn't be opened or used. */
export class WebSocketError extends Error {
    /**
     * @param status The HTTP status the server refused the upgrade with, if it got that far
     */
    constructor(
        readonly url: string,
        message: string,
        readonly status?: number,
        options?: ErrorOptions,
    ) {
        super(`${message} (${url})`, options);
        this.name = "WebSocketError";
    }
}
