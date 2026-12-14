/** Turns a trickled WebRTC offer into the complete one HTTP signaling needs. */
export class OfferSdp {
    /**
     * Appends the trickled candidates to the offer as `a=candidate` lines.
     *
     * @param candidates `CANDIDATEADD` payloads, with or without the `a=` prefix
     */
    static complete(sdp: string, candidates: readonly string[]): string {
        let out = `${sdp.replace(/\s+$/, "")}\r\n`;
        for (const raw of candidates) {
            const candidate = raw.trim();
            if (candidate !== "") {
                out += `${candidate.startsWith("a=") ? candidate : `a=${candidate}`}\r\n`;
            }
        }
        return out;
    }

    /** Drops IPv6 candidates, so the client reaches the server over IPv4. */
    static withoutIpv6Candidates(sdp: string): string {
        return sdp
            .split("\r\n")
            .filter((line, i, lines) => i < lines.length - 1 || line !== "")
            .filter((line) => {
                if (!line.startsWith("a=candidate:")) {
                    return true;
                }
                // a=candidate:<foundation> <component> <transport> <priority> <address> <port> typ …
                const address = line.trim().split(" ")[4];
                return address === undefined || !address.includes(":");
            })
            .map((line) => `${line}\r\n`)
            .join("");
    }
}
