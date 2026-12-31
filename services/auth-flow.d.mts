/** What a failed request threw, as far as these decisions read it (an ApiError, or anything else). */
export type AuthErrorLike = unknown;
/** A sign-up waiting for its e-mailed code, as kept on the phone. `sentAt` is when Keystone answered (ms). */
export type PendingSignUp = { email: string; signUpTicket: string | null; sentAt: number; codeSent: boolean; expiresInMinutes: number | null };
export type SignUpResult = { email: string; expiresInMinutes: number | null; emailSent: boolean; signUpTicket: string | null };
export type Headline = { title: string; sub: string };
export type AuthStage = { mode: 'signin' | 'join' | 'verify'; state: 'working' | 'success' | 'failure'; headline?: Headline | null };

export declare const GENERIC_SIGN_UP: string;
export declare const GENERIC_SIGN_IN: string;
export declare const GENERIC_VERIFY: string;
export declare const RESEND_FAILED: string;
export declare const ACCOUNT_EXISTS: string;
export declare const WRONG_CODE: string;
export declare const WRONG_PASSWORD: string;
export declare const CHECK_FIELD: string;
export declare const PASSWORD_NOT_KEPT: string;
export declare const RESEND_SECONDS: number;
export declare const PENDING_MAX_AGE_MS: number;

export declare function sentence(value: unknown): string;
export { TOO_MANY, THROTTLER_TEXT, isRouteThrottle, parseRetryAfter, tooManyMessage } from './api-error.mjs';

export declare function signUpResponse(data: unknown): SignUpResult | null;
export declare function signUpHeadline(result: Pick<SignUpResult, 'email' | 'emailSent'> | null | undefined): Headline;
export declare function signUpFailure(error: AuthErrorLike): { message: string; actions: ('signin' | 'forgot')[] };

export type SignUpField = 'fullName' | 'businessName' | 'email' | 'phone' | 'password' | 'confirm';
export declare function mobileDigits(raw: unknown): string;
export declare function signUpFieldErrors(form: Partial<Record<SignUpField, string>>): Partial<Record<SignUpField, string>>;
export declare function signUpServerFieldErrors(error: AuthErrorLike): Partial<Record<SignUpField, string>>;
export declare function signInFieldErrors(form: { email?: string; password?: string }): { email?: string; password?: string };

export declare function signInFailure(error: AuthErrorLike, typedEmail?: string):
  | { kind: 'verify'; message: string; pending: { email: string; signUpTicket: string | null; codeSent: boolean; expiresInMinutes: null } }
  | { kind: 'error'; message: string; passwordRejected?: true };

export declare function makePending(input: { email: string; signUpTicket?: string | null; codeSent?: boolean; expiresInMinutes?: number | null }, now?: number): PendingSignUp;
export declare function parsePending(raw: unknown): PendingSignUp | null;
export declare function pendingIsFresh(record: PendingSignUp | null | undefined, now?: number): boolean;
export declare function pendingFor(record: PendingSignUp | null | undefined, email: string, now?: number): PendingSignUp | null;
export declare function ticketFor(record: PendingSignUp | null | undefined, email: string, now?: number): string | undefined;

export declare function initialCooldown(record: PendingSignUp | null | undefined, now?: number, resendSeconds?: number): number;
export declare function expiryText(minutes: number): string;
export declare function codeStepIntro(record: PendingSignUp | null | undefined, now?: number): { text: string; tone: 'info' } | null;
export declare function codeStepSubtitle(email: string, record: PendingSignUp | null | undefined): string;
export declare function verifyBlock(input: { email: string; code: string; sending: boolean; length?: number }): { silent: boolean; message: string } | null;
export declare function verifyFailure(error: AuthErrorLike): { message: string; clearCode: boolean };
export declare function verifyNotice(data: unknown): string | null;
export declare function resentMessage(expiresInMinutes?: number | null): string;
export declare function resendFailure(error: AuthErrorLike, resendSeconds?: number): { message: string; cooldown: number };
export declare function authStageCopy(stage: AuthStage | null | undefined): Headline;
