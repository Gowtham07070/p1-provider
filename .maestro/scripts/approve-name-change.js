// Approves the pending business-name change as a Keystone administrator, through the same API the admin app uses.
// Runs on this computer (not in the emulator), so the test backend is at 127.0.0.1.
const api = API_URL || 'http://127.0.0.1:3101/api/v1';
const headers = { 'Content-Type': 'application/json' };
const signIn = http.post(`${api}/auth/login`, { headers, body: JSON.stringify({ email: ADMIN_EMAIL, password: PASSWORD }) });
if (signIn.status !== 200) throw new Error(`Admin sign-in failed (${signIn.status})`);
const token = json(signIn.body).accessToken;
const auth = { ...headers, Authorization: `Bearer ${token}` };
const pending = json(http.get(`${api}/admin/provider-change-requests?status=PENDING`, { headers: auth }).body);
const request = pending.find((row) => row.type === 'BUSINESS_NAME');
if (!request) throw new Error('No pending business-name change was found');
const approved = http.post(`${api}/admin/provider-change-requests/${request.id}/approve`, { headers: auth, body: JSON.stringify({ note: 'Approved by the automated UI test' }) });
if (approved.status !== 200) throw new Error(`Approval failed (${approved.status}): ${approved.body}`);
output.approvedRequestId = request.id;
