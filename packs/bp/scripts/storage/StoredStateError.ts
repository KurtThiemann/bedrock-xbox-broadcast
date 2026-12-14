/** A stored value exists but can't be read: the secret changed, or the data was damaged or tampered with. */
export class StoredStateError extends Error {
    constructor(
        readonly key: string,
        message: string,
        options?: ErrorOptions,
    ) {
        super(`Stored ${key}: ${message}`, options);
        this.name = "StoredStateError";
    }
}
