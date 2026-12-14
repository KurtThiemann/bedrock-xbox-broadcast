/** Parses the timestamps Microsoft's services send. `Date.parse` isn't relied on: its accepted formats vary. */
export class Timestamps {
    private static readonly ISO =
        /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/;
    private static readonly HTTP = /^[A-Za-z]{3}, (\d{2}) ([A-Za-z]{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
    private static readonly MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    /**
     * ISO 8601 with a zone, any number of fractional digits (Xbox sends 7): `2026-12-28T12:00:00.1234567Z`.
     *
     * @returns Unix milliseconds
     * @throws RangeError if it isn't in that format
     */
    static parseIso(text: string): number {
        const m = Timestamps.ISO.exec(text.trim());
        if (!m) {
            throw new RangeError(`Not an ISO 8601 timestamp: ${JSON.stringify(text)}`);
        }
        const fraction = m[7] ? Number((m[7] + "00").slice(0, 3)) : 0;
        let offsetMinutes = 0;
        const zone = m[8] as string;
        if (zone !== "Z") {
            const digits = zone.replace(":", "");
            offsetMinutes = (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5))) * (zone[0] === "-" ? -1 : 1);
        }
        const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), fraction);
        return utc - offsetMinutes * 60_000;
    }

    /**
     * An HTTP `Date` header: `Mon, 14 Dec 2026 12:48:47 GMT`.
     *
     * @returns Unix milliseconds
     * @throws RangeError if it isn't in that format
     */
    static parseHttpDate(text: string): number {
        const m = Timestamps.HTTP.exec(text.trim());
        const month = m ? Timestamps.MONTHS.indexOf(m[2] as string) : -1;
        if (!m || month < 0) {
            throw new RangeError(`Not an HTTP date: ${JSON.stringify(text)}`);
        }
        return Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6]));
    }
}
