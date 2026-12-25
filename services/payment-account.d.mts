export type PaymentAccountForm = {
  legalBusinessName: string; businessType: string; pan: string; contactName: string; email: string; phone: string;
  street1: string; city: string; state: string; postalCode: string;
  beneficiaryName: string; accountNumber: string; accountNumberAgain: string; ifsc: string; termsAccepted: boolean;
};
/** Why the last send stopped part-way, while the status is SETTING_UP. */
export type PaymentAccountProblem = 'NOT_ENABLED' | 'DETAILS_REJECTED' | 'UNREACHABLE';
/** The bank account last sent, as Keystone keeps it: never the full account number. */
export type PaymentAccountBank = { beneficiaryName: string; accountLast4: string; ifsc: string };
export type PaymentAccountStatus = {
  status: string; canReceiveOnlinePayments: boolean; canSubmit: boolean; problem?: PaymentAccountProblem | null; bank?: PaymentAccountBank | null;
  /** True once the account is activated and set up: a change of bank can then be requested. Missing on older backends (treated as false). */
  canRequestBankChange?: boolean;
};
export declare const BUSINESS_TYPES: ReadonlyArray<{ value: string; label: string }>;
export declare const INDIAN_STATES: readonly string[];
export declare function stateForCity(city: string | null | undefined): string;
export declare function tidyPan(value: string): string;
export declare function tidyIfsc(value: string): string;
export declare function tidyDigits(value: string, max: number): string;
export declare function tidyPhone(value: string | null | undefined): string;
export declare function initialForm(input?: { bank?: PaymentAccountBank | null; user?: { fullName?: string; name?: string; email?: string; phone?: string } | null; profile?: { businessName?: string; city?: string | null } | null; address?: string; pincode?: string }): PaymentAccountForm;
export declare function paymentAccountProblems(form: PaymentAccountForm): Partial<Record<keyof PaymentAccountForm, string>>;
export declare function withTestDetails(form: PaymentAccountForm): PaymentAccountForm;
export declare function paymentAccountBody(form: PaymentAccountForm): Record<string, unknown>;
export declare function accountStatusView(status: PaymentAccountStatus | null | undefined): { title: string; body: string; tone: 'ok' | 'warn' | 'bad' | 'brand'; form: boolean };
export declare function bankChangeAvailability(status: Pick<PaymentAccountStatus, 'status' | 'canRequestBankChange'> | null | undefined): 'form' | 'checking' | 'hidden';
export declare const BANK_CHANGE_CHECKING: string;
