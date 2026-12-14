import { JsonFormatError } from "./JsonFormatError.ts";
import { Timestamps } from "./Timestamps.ts";

/** Reads fields of a JSON object, failing with the path of whatever is missing or of the wrong type. */
export class JsonReader {
    private constructor(
        private readonly value: Readonly<Record<string, unknown>>,
        private readonly path: string,
    ) {}

    /** @throws JsonFormatError unless `value` is a JSON object */
    static of(value: unknown, path = "$"): JsonReader {
        if (typeof value !== "object" || value === null || Array.isArray(value)) {
            throw new JsonFormatError(`${path} is not an object`);
        }
        return new JsonReader(value as Record<string, unknown>, path);
    }

    /** @throws JsonFormatError unless `text` is a JSON object */
    static parse(text: string, what: string): JsonReader {
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch {
            throw new JsonFormatError(`${what} is not JSON: ${text.slice(0, 200)}`);
        }
        return JsonReader.of(value, what);
    }

    /** The object's field names. */
    keys(): string[] {
        return Object.keys(this.value);
    }

    has(name: string): boolean {
        return this.value[name] !== undefined && this.value[name] !== null;
    }

    string(name: string): string {
        const value = this.value[name];
        if (typeof value !== "string") {
            throw new JsonFormatError(`${this.path}.${name} is not a string`);
        }
        return value;
    }

    optionalString(name: string): string | undefined {
        return this.has(name) ? this.string(name) : undefined;
    }

    number(name: string): number {
        const value = this.value[name];
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new JsonFormatError(`${this.path}.${name} is not a number`);
        }
        return value;
    }

    optionalNumber(name: string): number | undefined {
        return this.has(name) ? this.number(name) : undefined;
    }

    /** An ISO 8601 string field, as Unix milliseconds. */
    isoTime(name: string): number {
        try {
            return Timestamps.parseIso(this.string(name));
        } catch (error) {
            throw error instanceof JsonFormatError ? error : new JsonFormatError(`${this.path}.${name} is not an ISO 8601 time`);
        }
    }

    object(name: string): JsonReader {
        return JsonReader.of(this.value[name], `${this.path}.${name}`);
    }

    /** The objects of an array field. */
    objects(name: string): JsonReader[] {
        const value = this.value[name];
        if (!Array.isArray(value)) {
            throw new JsonFormatError(`${this.path}.${name} is not an array`);
        }
        return value.map((item, i) => JsonReader.of(item, `${this.path}.${name}[${i}]`));
    }
}
