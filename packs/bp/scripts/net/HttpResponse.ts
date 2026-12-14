/** A received HTTP response. Header lookups ignore case. */
export class HttpResponse {
    private readonly headers: ReadonlyMap<string, string>;

    constructor(
        readonly status: number,
        readonly body: string,
        headers: Iterable<readonly [string, string]> = [],
    ) {
        const map = new Map<string, string>();
        for (const [name, value] of headers) {
            const key = name.toLowerCase();
            // Repeated headers are joined the way HTTP allows for most of them
            map.set(key, map.has(key) ? `${map.get(key)}, ${value}` : value);
        }
        this.headers = map;
    }

    /** The header's value, or undefined when it wasn't sent. */
    getHeader(name: string): string | undefined {
        return this.headers.get(name.toLowerCase());
    }

    isSuccess(): boolean {
        return this.status >= 200 && this.status <= 299;
    }

    /** @throws SyntaxError if the body isn't JSON */
    json(): unknown {
        return JSON.parse(this.body);
    }
}
