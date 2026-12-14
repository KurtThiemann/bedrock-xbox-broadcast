/** Percent-encoding for query strings and form bodies, since the engine has no `URLSearchParams`. */
export class UrlEncoding {
    /** `a=1&b=2`, every name and value percent-encoded (spaces as `%20`). Order is kept. */
    static encodeParams(params: Readonly<Record<string, string>> | readonly (readonly [string, string])[]): string {
        const entries = Array.isArray(params) ? params : Object.entries(params);
        return entries.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join("&");
    }

    /** Appends parameters to a URL that may already have a query. */
    static withQuery(url: string, params: Readonly<Record<string, string>> | readonly (readonly [string, string])[]): string {
        const query = UrlEncoding.encodeParams(params);
        if (query === "") {
            return url;
        }
        return `${url}${url.includes("?") ? "&" : "?"}${query}`;
    }
}
