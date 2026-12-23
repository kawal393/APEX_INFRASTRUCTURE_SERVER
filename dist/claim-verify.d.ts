export declare const ENGINE_VERSION = "apex-verify/1.1.0";
export declare const OPERATIONS: readonly ["compare", "sum", "difference", "product", "ratio", "percent", "percent_change"];
export type Operation = (typeof OPERATIONS)[number];
export type Status = "RECONCILED" | "VARIANCE" | "INDETERMINATE" | "UNSUPPORTED";
export type RoundingMode = "half_even" | "half_up";
interface Dec {
    c: bigint;
    s: number;
}
export declare function parseDecimal(v: unknown): Dec | null;
export declare function decToString(d: Dec): string;
export declare function roundTo(d: Dec, decimals: number, mode: RoundingMode): Dec;
export interface VerifyResult {
    status: Status;
    operation: string;
    inputs: (string | null)[];
    claimed: string | null;
    computed: string | null;
    difference: string | null;
    relative_difference: string | null;
    tolerance: {
        absolute: string;
        relative: string | null;
    };
    rounding: {
        decimals: number;
        mode: RoundingMode;
    } | null;
    unit: string | null;
    label: string | null;
    reason: string;
    engine: string;
}
export type VerifyOutcome = {
    ok: true;
    result: VerifyResult;
} | {
    ok: false;
    error: string;
};
export declare function verifyClaim(body: unknown): VerifyOutcome;
export declare function canonicalJson(v: unknown): string;
export {};
