export type PhoneStatus = { phone: string | null; phoneVerifiedAt: string | null; phoneVerifiedVia: 'SMS' | 'STAFF' | null; smsAvailable: boolean };
export type CodeSent = { masked: string; expiresInMinutes: number | null; resendAfterSeconds: number };
export type PhoneChangeResult =
  | ({ step: 'code' } & CodeSent)
  | { step: 'done'; phone: string; confirmed: boolean; via: 'SMS' | 'STAFF' | null };
export type PhoneStatusView = { title: string; sub: string; tag: string; tone: 'ok' | 'warn'; action: 'confirm' | null };

export declare function tenDigitMobile(value: unknown): string | null;
export declare function displayPhone(phone: unknown): string;
export declare function newPhoneProblem(value: string): string | null;
export declare function phoneStatusView(status: PhoneStatus | null | undefined): PhoneStatusView | null;
export declare function codeSentView(data: unknown): CodeSent | null;
export declare function phoneChangeResult(data: unknown): PhoneChangeResult | null;
export declare function phoneChangedText(result: { phone: string; confirmed: boolean } | null | undefined): string;
export declare function codeSentText(sent: CodeSent | null | undefined): string;
export declare function phoneErrorMessage(error: unknown, fallback?: string): string;
