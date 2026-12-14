/** JSON from a service doesn't have the expected shape. */
export class JsonFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "JsonFormatError";
    }
}
