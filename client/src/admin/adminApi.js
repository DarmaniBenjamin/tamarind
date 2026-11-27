import { useEffect, useState } from 'react';

// Admin login is kept separate from the customer login (different token, different storage key).
let meAsk = null; // the logged-in staff member, asked once per login
export const adminSession = {
  get token() { return localStorage.getItem('tm_admin_token'); },
  set token(v) { meAsk = null; v ? localStorage.setItem('tm_admin_token', v) : localStorage.removeItem('tm_admin_token'); },
};

export async function adminApi(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(adminSession.token ? { Authorization: `Bearer ${adminSession.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') {
    adminSession.token = null;
    window.location.href = '/admin/login';
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

// { id, name, email, role } of whoever is logged in.
export const getAdminMe = () => (meAsk ||= adminApi('/me').catch((e) => { meAsk = null; throw e; }));
export function useAdminMe() {
  const [me, setMe] = useState(null);
  useEffect(() => { if (adminSession.token) getAdminMe().then(setMe).catch(() => {}); }, []);
  return me;
}

export const ROLES = [
  ['owner', 'Owner', 'Everything, including Settings and staff logins'],
  ['staff', 'Staff', 'Day-to-day work: applications, payments, stores and employers'],
  ['viewer', 'View only', 'Can look at everything but change nothing'],
];
export const roleLabel = (r) => ROLES.find(([k]) => k === r)?.[1] || r;

// Readable text for the activity feed.
const ACTIONS = {
  purchase_approved: 'Purchase approved',
  installment_paid: 'Payment received',
  payment_late_card_frozen: 'Payment missed, card frozen',
  customer_approved: 'Customer approved',
  customer_declined: 'Application declined',
  limit_changed: 'Limit changed',
  account_frozen: 'Account frozen',
  account_unfrozen: 'Account unfrozen',
  note_added: 'Note added',
  card_frozen: 'Customer froze their card',
  card_unfrozen: 'Customer unfroze their card',
  application_submitted: 'New application',
  id_photo_uploaded: 'ID photo uploaded',
  id_photos_requested: 'New ID photos requested',
  agreement_accepted: 'Agreement signed, card issued',
  terms_accepted: 'Account terms signed',
  plan_extended: 'Switched to monthly payments',
  settings_changed: 'Settings changed',
  admin_created: 'Admin login created',
  admin_password_changed: 'Admin password changed',
  admin_removed: 'Admin login removed',
  admin_locked: 'Admin login locked',
  id_verified: 'ID verified',
  account_blocked: 'Account blocked',
  account_unblocked: 'Account unblocked',
  customer_deleted: 'Customer deleted',
  store_added: 'Store added',
  store_updated: 'Store details changed',
  store_turned_on: 'Store turned on',
  store_turned_off: 'Store turned off',
  store_deleted: 'Store deleted',
  store_login_added: 'Store login added',
  store_login_password_set: 'Store login password changed',
  store_login_turned_on: 'Store login turned on',
  store_login_turned_off: 'Store login turned off',
  store_paid_out: 'Store paid out',
  employer_added: 'Employer added',
  employer_updated: 'Employer details changed',
  employer_turned_on: 'Employer turned on',
  employer_turned_off: 'Employer turned off',
  employer_deleted: 'Employer deleted',
  payroll_list_downloaded: 'Deduction list downloaded',
  payroll_received: 'Salary deductions received',
  payment_reported: 'Customer says they paid',
  payment_confirmed: 'Payment confirmed',
  payment_rejected: 'Payment not found',
  passcode_reset: 'Passcode reset by staff',
  passcode_changed: 'Customer changed passcode',
  purchase_refunded: 'Purchase refunded',
  customer_paid_back: 'Customer paid back',
  admin_role_changed: 'Staff role changed',
  admin_turned_on: 'Staff login turned on',
  admin_turned_off: 'Staff login turned off',
  admin_password_set: 'Staff password reset',
  employer_login_added: 'Employer login added',
  employer_login_password_set: 'Employer login password changed',
  employer_login_turned_on: 'Employer login turned on',
  employer_login_turned_off: 'Employer login turned off',
  remittance_sent: 'Employer says they sent payments',
  remittance_confirmed: 'Employer payments received',
  remittance_rejected: 'Employer payments not found',
  employee_left_reported: 'Employer says customer left the job',
  salary_deduction_on: 'Salary deduction turned on',
  salary_deduction_off: 'Salary deduction turned off',
};
// Download a file (PDF, CSV) that needs the admin login.
export async function adminDownload(path) {
  const res = await fetch(`/api/admin${path}`, { headers: { Authorization: `Bearer ${adminSession.token}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not download the file');
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'download';
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export const actionLabel = (a) => ACTIONS[a] || a.replace(/_/g, ' ');

export const dateTime = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const statusChip = (s) => ({ pending: 'chip-violet', approved: 'chip-green', frozen: 'chip-red', closed: 'chip-red', blocked: 'chip-red' }[s] || 'chip-violet');
