/** A token isn't a well-formed JWT. */
export class JwtFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "JwtFormatError";
    }
}
