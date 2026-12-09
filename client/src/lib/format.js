const TZ = 'Asia/Kolkata';
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–');
export const fmtDate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '–');
export const todayStr = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the browser's timezone
export const nowTimeStr = () => new Date().toTimeString().slice(0, 5);
/** <input type="datetime-local"> value for "now + hours" in local time */
export const localInput = (hours = 0) => {
  const d = new Date(Date.now() + hours * 3600 * 1000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
export const toIso = (local) => (local ? new Date(local).toISOString() : '');
export const titleCase = (s) => (s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export const ROLE_LABEL = {
  super_admin: 'Super Admin', campus_admin: 'Campus Administrator', hod: 'Head of Department', faculty: 'Faculty / Staff',
  student: 'Student', security: 'Security', maintenance: 'Maintenance Staff', event_coordinator: 'Event Coordinator',
};
