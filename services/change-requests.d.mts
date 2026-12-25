export type ChangeRequestType = 'BUSINESS_NAME' | 'BANK_ACCOUNT';
export type ChangeRequestStatus = 'PENDING' | 'APPLIED' | 'REJECTED' | 'CANCELLED';
/** The bank as Keystone returns it: never the full account number. */
export type MaskedBank = { maskedAccount: string; bankCode: string; holderInitial: string };
/** One change request, as the partner app lists it. */
export type ChangeRequestView = {
  id: string;
  type: ChangeRequestType;
  status: ChangeRequestStatus;
  newBusinessName: string | null;
  maskedBank: MaskedBank | null;
  reason: string | null;
  requestedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  applyFailure: string | null;
  /** Why an approved change could not be applied: REJECTED (Razorpay refused the details) or RETRYABLE (the team retries). */
  applyFailureKind?: 'RETRYABLE' | 'REJECTED' | null;
  /** True while an approval is being applied right now. */
  applying?: boolean;
};
export type BankChangeForm = { beneficiaryName: string; accountNumber: string; accountNumberAgain: string; ifsc: string; reason: string };
export declare const NAME_MIN: number;
export declare const NAME_MAX: number;
export declare const REASON_MAX: number;
export declare const ACCOUNT_MIN: number;
export declare const ACCOUNT_MAX: number;
export declare const BENEFICIARY_MAX: number;
export declare function tidyAccountNumber(value: string): string;
export declare function tidyIfsc(value: string): string;
export declare function businessNameProblem(name: string, current?: string): string | null;
export declare function reasonProblem(reason: string | null | undefined): string | null;
export declare function bankChangeProblems(form: BankChangeForm): Partial<Record<keyof BankChangeForm, string>>;
export declare function bankChangeBody(form: BankChangeForm): { accountNumber: string; ifsc: string; beneficiaryName: string; reason?: string };
export declare function businessNameBody(name: string, reason?: string | null): { newBusinessName: string; reason?: string };
export declare const CHANGE_TYPE_LABEL: Readonly<Record<ChangeRequestType, string>>;
export declare function changeStatusView(request: Pick<ChangeRequestView, 'status'> | null | undefined): { label: string; tone: 'brand' | 'ok' | 'warn' | 'bad' };
export declare function changeRequestTitle(request: Pick<ChangeRequestView, 'type' | 'newBusinessName' | 'maskedBank'>): string;
export declare function changeRequestNote(request: Pick<ChangeRequestView, 'status' | 'decisionNote' | 'applyFailure' | 'applyFailureKind' | 'applying'>): string | null;
export declare function canCancelChange(request: Pick<ChangeRequestView, 'status' | 'applying'> | null | undefined): boolean;
export declare function pendingBankRequest(rows: ChangeRequestView[] | null | undefined): ChangeRequestView | null;
export declare function requestDate(value: string | number | Date | null | undefined): string | null;
/** `error` is what a failed list request threw. Null means: show nothing. */
export declare function changeListError(error: unknown, shownBefore: boolean): { message: string; retry: true } | null;
export declare function bankConfirmText(form: Pick<BankChangeForm, 'accountNumber' | 'ifsc'>): string;
/** `error` is what a failed request threw: an ApiError (with `reason` and `status`) or anything else. */
export declare function changeRequestErrorMessage(error: unknown, fallback?: string): string;
