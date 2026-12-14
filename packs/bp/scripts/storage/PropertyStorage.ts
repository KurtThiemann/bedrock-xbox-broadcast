/** Named string values that survive restarts. */
export interface PropertyStorage {
    /** Most characters one value may have. */
    readonly maxValueLength: number;
    get(name: string): string | undefined;
    /** `undefined` removes the value. */
    set(name: string, value: string | undefined): void;
}
