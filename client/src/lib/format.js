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

export const CAMPUS_BLOCKS = [
  'IT Block',
  'Aided Block',
  'Evening Block',
  'Autonomous Block',
  'Garden Block',
  'Golden Jubilee Block',
  'Media Block',
  'Main Auditorium',
  'Indoor Stadium',
  'Girls Hostel',
];

export const SHIFT_LABEL = {
  aided: 'Aided (8:20 AM – 12:50 PM)',
  shift_1: 'Shift I (8:20 AM – 12:50 PM)',
  shift_2: 'Shift II (1:00 PM – 5:30 PM)',
  all: 'All Shifts',
};

export const SHIFT_SHORT = {
  aided: 'Aided',
  shift_1: 'Shift I',
  shift_2: 'Shift II',
  all: 'All Shifts',
};
