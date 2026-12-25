/**
 * The "Get paid online" form: what a partner gives Keystone so Razorpay can send their share of online payments to their bank. Plain JavaScript so
 * the rules can be unit tested. The patterns match what Keystone accepts; PAN and bank details go on to Razorpay and are never stored by Keystone.
 */

export const BUSINESS_TYPES = Object.freeze([
  { value: 'individual', label: 'Individual' },
  { value: 'proprietorship', label: 'Sole proprietor' },
  { value: 'partnership', label: 'Partnership firm' },
  { value: 'llp', label: 'LLP' },
  { value: 'private_limited', label: 'Private limited company' },
  { value: 'public_limited', label: 'Public limited company' },
  { value: 'trust', label: 'Trust' },
  { value: 'society', label: 'Society' },
  { value: 'ngo', label: 'NGO' },
  { value: 'not_yet_registered', label: 'Not registered yet' },
]);

export const INDIAN_STATES = Object.freeze(['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala',
  'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal']);

/** The state a well-known city is in, to fill the form in for the partner. */
const CITY_STATE = { bengaluru: 'Karnataka', bangalore: 'Karnataka', mysuru: 'Karnataka', mysore: 'Karnataka', chennai: 'Tamil Nadu', hyderabad: 'Telangana',
  mumbai: 'Maharashtra', pune: 'Maharashtra', delhi: 'Delhi', 'new delhi': 'Delhi', kolkata: 'West Bengal', kochi: 'Kerala' };
export const stateForCity = city => CITY_STATE[String(city ?? '').trim().toLowerCase()] ?? '';

const text = value => String(value ?? '').trim();
export const tidyPan = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
export const tidyIfsc = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
export const tidyDigits = (value, max) => String(value ?? '').replace(/\D/g, '').slice(0, max);
/** An Indian mobile as ten digits, whatever +91, 0 or spacing it was written with. */
export function tidyPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return (digits.length > 10 && /^(?:91|0)/.test(digits) ? digits.slice(-10) : digits).slice(0, 10);
}

/** The empty form, with what Keystone already knows filled in. */
export function initialForm({ user, profile, address, pincode, bank } = {}) {
  const city = text(profile?.city);
  return {
    legalBusinessName: text(profile?.businessName), businessType: '', pan: '',
    contactName: text(user?.fullName || user?.name), email: text(user?.email), phone: tidyPhone(user?.phone),
    street1: text(address).slice(0, 100), city, state: stateForCity(city), postalCode: tidyDigits(pincode, 6),
    // The holder's name and IFSC last sent come back; the account number is never kept, so it is typed again.
    beneficiaryName: text(bank?.beneficiaryName), accountNumber: '', accountNumberAgain: '', ifsc: tidyIfsc(bank?.ifsc), termsAccepted: false,
  };
}

const NAME = value => text(value).length >= 2 && text(value).length <= 100;

/** What is wrong with each field, or nothing for a field that is fine. */
export function paymentAccountProblems(form) {
  const problems = {};
  if (!NAME(form.legalBusinessName)) problems.legalBusinessName = 'Enter the business name as it is registered, or your own name.';
  if (!BUSINESS_TYPES.some(type => type.value === form.businessType)) problems.businessType = 'Choose your business type.';
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(form.pan)) problems.pan = 'Enter a 10-character PAN, like ABCDE1234F.';
  if (!NAME(form.contactName)) problems.contactName = 'Enter the contact person’s name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(form.email))) problems.email = 'Enter a valid email address.';
  if (!/^[6-9]\d{9}$/.test(form.phone)) problems.phone = 'Enter a 10-digit mobile number.';
  if (text(form.street1).length < 2) problems.street1 = 'Enter the business address.';
  if (text(form.city).length < 2) problems.city = 'Enter the city.';
  if (!INDIAN_STATES.includes(form.state)) problems.state = 'Choose the state.';
  if (!/^[1-9]\d{5}$/.test(form.postalCode)) problems.postalCode = 'Enter a 6-digit pincode.';
  if (!NAME(form.beneficiaryName)) problems.beneficiaryName = 'Enter the name exactly as the bank shows it.';
  if (!/^\d{9,18}$/.test(form.accountNumber)) problems.accountNumber = 'Enter the account number: 9 to 18 digits.';
  else if (form.accountNumberAgain !== form.accountNumber) problems.accountNumberAgain = 'The two account numbers are different.';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc)) problems.ifsc = 'Enter the 11-character IFSC, like HDFC0001234.';
  if (form.termsAccepted !== true) problems.termsAccepted = 'Accept the terms to continue.';
  return problems;
}

/** What Keystone takes. Address lines beyond 100 characters continue on the second line. */
export function paymentAccountBody(form) {
  const street = text(form.street1);
  return {
    email: text(form.email), phone: form.phone, legalBusinessName: text(form.legalBusinessName), businessType: form.businessType,
    contactName: text(form.contactName), pan: form.pan,
    address: { street1: street.slice(0, 100), ...(street.length > 100 ? { street2: street.slice(100, 200).trim() } : {}),
      city: text(form.city).slice(0, 50), state: form.state, postalCode: form.postalCode },
    bank: { accountNumber: form.accountNumber, ifsc: form.ifsc, beneficiaryName: text(form.beneficiaryName) },
    termsAccepted: true,
  };
}

/** Where the partner stands, in their words. `form` says whether the form is shown. */
export function accountStatusView(status) {
  switch (status?.status) {
    case 'activated': return { title: 'You can receive online payments', body: 'Customers can pay you in the app. Your share goes to your bank account.', tone: 'ok', form: false };
    case 'submitted':
    case 'under_review': return { title: 'Razorpay is checking your details', body: 'This usually takes 1 to 3 working days. Pull down to check again.', tone: 'warn', form: false };
    case 'needs_clarification': return { title: 'Razorpay needs a correction', body: 'Check your details below, especially the PAN and bank account, then send them again.', tone: 'bad', form: true };
    case 'rejected': return { title: 'Razorpay could not verify your details', body: 'Contact Keystone support to sort this out.', tone: 'bad', form: false };
    case 'SETTING_UP': return setupView(status.problem);
    default: return { title: 'Get paid online', body: 'Add your bank account so customers can pay you in the app.', tone: 'brand', form: true };
  }
}

/**
 * Whether the bank-change request is offered under the saved bank. Keystone says so in `canRequestBankChange` (true once the account is activated
 * and set up); while Razorpay is still checking, one line says why not yet. `status.bank` does not decide this: partners who set up before that
 * field existed have none.
 */
export function bankChangeAvailability(status) {
  if (status?.canRequestBankChange === true) return 'form';
  if (status?.status === 'submitted' || status?.status === 'under_review') return 'checking';
  return 'hidden';
}
export const BANK_CHANGE_CHECKING = 'You can ask to change your bank once Razorpay has finished checking.';

/** The details were sent but setup stopped part-way: say why, so the partner knows whether to fix something or simply try later. */
function setupView(problem) {
  switch (problem) {
    case 'NOT_ENABLED': return { title: 'Waiting on Razorpay', body: 'We sent your details, but Razorpay hasn’t switched on payments to partners for Keystone yet. Nothing is wrong with your details. Send them again in a little while.', tone: 'warn', form: true };
    case 'DETAILS_REJECTED': return { title: 'Razorpay didn’t accept these details', body: 'Check your PAN and bank account, then send them again.', tone: 'bad', form: true };
    case 'UNREACHABLE': return { title: 'Couldn’t reach Razorpay', body: 'Your details didn’t get through. Send them again in a few minutes.', tone: 'warn', form: true };
    default: return { title: 'Setup didn’t finish', body: 'Send your details again to finish setting up online payments.', tone: 'warn', form: true };
  }
}

/**
 * Sample details for trying the form against Razorpay's test mode (development builds only). The PAN, account number and IFSC are the samples from
 * Razorpay's own documentation, not anyone's real details; whatever the partner has already filled in (name, contact, address) is kept.
 */
export function withTestDetails(form) {
  const keep = (value, fallback) => (text(value) ? value : fallback);
  const contactName = keep(form.contactName, 'Test Partner');
  return {
    ...form,
    legalBusinessName: keep(form.legalBusinessName, contactName), businessType: 'individual', pan: 'AVOPB1111K',
    contactName, email: keep(form.email, 'partner.test@example.com'), phone: /^[6-9]\d{9}$/.test(form.phone) ? form.phone : '9876543210',
    street1: keep(form.street1, '12, MG Road, Indiranagar'), city: keep(form.city, 'Bengaluru'),
    state: INDIAN_STATES.includes(form.state) ? form.state : (stateForCity(form.city) || 'Karnataka'),
    postalCode: /^[1-9]\d{5}$/.test(form.postalCode) ? form.postalCode : '560038',
    beneficiaryName: contactName, accountNumber: '1234567890', accountNumberAgain: '1234567890', ifsc: 'HDFC0000317', termsAccepted: true,
  };
}
