export type LocationFields = { address: string; city: string; pincode: string };
export declare function areaFromGeocode(geocode: unknown): LocationFields;
export declare function splitSavedAddress(saved: string | null | undefined): { address: string; pincode: string };
export declare function joinAddress(address: string, pincode: string): string;
export declare function locationProblems(fields: LocationFields): { address: string | null; city: string | null; pincode: string | null };
export declare function geocodeQuery(fields: LocationFields): string;
export declare function placeLine(fields: LocationFields): string;
