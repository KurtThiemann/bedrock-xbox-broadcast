import type { PropertyStorage } from "../../scripts/storage/PropertyStorage.ts";

/** Properties in a map, in place of world dynamic properties. */
export class MemoryPropertyStorage implements PropertyStorage {
    readonly values = new Map<string, string>();

    constructor(readonly maxValueLength = 32767) {}

    get(name: string): string | undefined {
        return this.values.get(name);
    }

    set(name: string, value: string | undefined): void {
        if (value === undefined) {
            this.values.delete(name);
        } else if (value.length > this.maxValueLength) {
            throw new RangeError(`${name}: ${value.length} characters is over the limit of ${this.maxValueLength}`);
        } else {
            this.values.set(name, value);
        }
    }
}
