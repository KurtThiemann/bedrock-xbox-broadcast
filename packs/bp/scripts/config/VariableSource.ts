/** Where configuration values come from. */
export interface VariableSource {
    /** The value configured under `name`, or undefined when it isn't set. */
    get(name: string): unknown;
}
