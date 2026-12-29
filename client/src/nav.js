import { LayoutDashboard, Clock3, DoorOpen, CalendarCheck, QrCode, PartyPopper, Wrench, Bell, Users, MapPin, ScanLine, UserCircle, CalendarDays, MessagesSquare, GraduationCap, Megaphone, ScrollText } from 'lucide-react';

// One entry per menu item. `roles` controls who sees it (the server enforces the same rules).
const ALL = ['super_admin', 'campus_admin', 'hod', 'faculty', 'student', 'security', 'maintenance', 'event_coordinator'];
export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ALL, end: true },
  { to: '/gate-pass', label: 'Gate pass', icon: QrCode, roles: ['student', 'faculty', 'hod', 'campus_admin', 'super_admin'] },
  { to: '/scan', label: 'Gate scan', icon: ScanLine, roles: ['security', 'campus_admin'] },
  { to: '/movements', label: 'Movement log', icon: MapPin, roles: ['security', 'campus_admin', 'hod', 'super_admin'] },
  { to: '/latecomers', label: 'Latecomers', icon: Clock3, roles: ['security', 'campus_admin', 'hod', 'faculty', 'student', 'super_admin'] },
  { to: '/rooms', label: 'Classrooms', icon: DoorOpen, roles: ALL },
  { to: '/bookings', label: 'Hall booking', icon: CalendarCheck, roles: ['faculty', 'hod', 'event_coordinator', 'campus_admin', 'super_admin', 'security'] },
  { to: '/events', label: 'Events', icon: PartyPopper, roles: ['student', 'faculty', 'hod', 'event_coordinator', 'campus_admin', 'super_admin'] },
  { to: '/complaints', label: 'Complaints', icon: Wrench, roles: ALL },
  { to: '/timetable', label: 'Timetable', icon: CalendarDays, roles: ['student', 'faculty', 'hod', 'campus_admin', 'super_admin', 'event_coordinator'] },
  { to: '/results', label: 'Results', icon: GraduationCap, roles: ['student', 'faculty', 'hod', 'campus_admin', 'super_admin'] },
  { to: '/groups', label: 'Groups', icon: MessagesSquare, roles: ALL },
  { to: '/notices', label: 'Notice board', icon: Megaphone, roles: ALL },
  { to: '/admin', label: 'Administration', icon: Users, roles: ['super_admin'] },
  { to: '/notifications', label: 'Alerts', icon: Bell, roles: ALL, mobileOnly: true },
  { to: '/profile', label: 'Profile', icon: UserCircle, roles: ALL },
];

// Bottom navigation on phones: at most 5 items, chosen per role.
export const MOBILE = {
  student: ['/', '/gate-pass', '/timetable', '/results', '/groups'],
  security: ['/scan', '/latecomers', '/movements', '/notifications', '/profile'],
  maintenance: ['/', '/complaints', '/rooms', '/notifications', '/profile'],
  event_coordinator: ['/', '/events', '/bookings', '/notifications', '/profile'],
  faculty: ['/', '/gate-pass', '/timetable', '/results', '/groups'],
  hod: ['/', '/gate-pass', '/bookings', '/results', '/groups'],
  campus_admin: ['/', '/gate-pass', '/bookings', '/complaints', '/notifications'],
  super_admin: ['/', '/admin', '/complaints', '/notifications', '/profile'],
};
