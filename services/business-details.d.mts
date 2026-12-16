export declare const NAME_MIN: number;
export declare const NAME_MAX: number;
export declare const ABOUT_MAX: number;
export declare const YEARS_MAX: number;
export declare function parseYears(text: string): { ok: true; years: number | null } | { ok: false; message: string };
export type BusinessDetailsInput = { name: string; about: string; years: string };
export declare function businessDetailsProblems(input: BusinessDetailsInput): { name: string | null; about: string | null; years: string | null };
export declare function businessDetailsValid(input: BusinessDetailsInput): boolean;
export declare function businessDetailsChanges(
  saved: { name: string; about: string | null | undefined; years: number | null | undefined },
  input: BusinessDetailsInput,
): { businessName?: string; description?: string; yearsInBusiness?: number };
