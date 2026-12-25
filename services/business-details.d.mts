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
export declare const BUSINESS_DOCUMENT_AFTER_YEARS: number;
type DocumentLike = { documentType: string; status: string };
export declare function businessDetailsComplete(profile: { businessName?: string; description?: string | null; yearsInBusiness?: number | null } | null | undefined): boolean;
export declare function needsBusinessDocument(years: number | null | undefined): boolean;
export declare function hasBusinessDocument(records: readonly DocumentLike[] | null | undefined): boolean;
export declare function businessDocumentMissing(years: number | null | undefined, records: readonly DocumentLike[] | null | undefined): boolean;
