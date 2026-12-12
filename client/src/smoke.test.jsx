// Render smoke test: every page, for every role, against the REAL running API (npm run dev:server must be up on :4000).
// Catches crashes, missing imports and broken data shapes. Fails (never skips) if the API is not reachable.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';

vi.mock('./components/MapPicker.jsx', () => ({ default: () => <div data-testid="map" /> }));
vi.mock('./components/QrScanner.jsx', () => ({ default: () => <div data-testid="scanner" /> }));

const BASE = process.env.API_BASE || 'http://localhost:4000';
const realFetch = globalThis.fetch;
let cookie = '';
globalThis.fetch = (url, opts = {}) => realFetch(url.startsWith('/') ? BASE + url : url, { ...opts, headers: { ...(opts.headers || {}), Cookie: cookie } });

let alive = false;
beforeAll(async () => { try { alive = (await realFetch(BASE + '/api/health')).ok; } catch { alive = false; } });

const USERS = {
  student: 'student@campus.test', faculty: 'faculty.cs@campus.test', hod: 'hod.cs@campus.test', security: 'security@campus.test',
  campus_admin: 'campusadmin@campus.test', event_coordinator: 'coordinator@campus.test', maintenance: 'electrical@campus.test', super_admin: 'admin@campus.test',
};
const ROUTES = {
  student: ['/', '/gate-pass', '/gate-pass?tab=new', '/latecomers', '/rooms', '/events', '/events?tab=registrations', '/events/1', '/complaints', '/notifications', '/profile'],
  faculty: ['/', '/gate-pass', '/gate-pass?tab=history', '/latecomers', '/rooms', '/bookings', '/bookings?tab=mine', '/bookings?tab=calendar', '/events', '/events?tab=mine', '/events?tab=attendance', '/complaints', '/complaints?tab=mine', '/complaints/1', '/notifications', '/profile'],
  hod: ['/', '/gate-pass', '/latecomers', '/latecomers?tab=repeat', '/rooms', '/bookings', '/bookings?tab=approvals', '/events', '/events?tab=approvals', '/events/2', '/complaints', '/complaints?tab=report', '/movements'],
  security: ['/', '/scan', '/movements', '/latecomers', '/rooms', '/bookings', '/complaints'],
  campus_admin: ['/', '/gate-pass', '/scan', '/movements', '/latecomers', '/latecomers?tab=repeat', '/rooms', '/bookings', '/bookings?tab=approvals', '/bookings?tab=all', '/events', '/events?tab=approvals', '/events?tab=mine', '/complaints', '/complaints/2', '/complaints?tab=report'],
  event_coordinator: ['/', '/rooms', '/bookings', '/bookings?tab=new', '/events', '/events?tab=mine', '/events?tab=attendance', '/events/1', '/complaints'],
  maintenance: ['/', '/complaints', '/complaints/1', '/rooms'],
  super_admin: ['/', '/admin', '/admin?tab=departments', '/admin?tab=geofence', '/latecomers', '/rooms', '/bookings', '/events', '/complaints', '/movements'],
};

async function signIn(role) {
  cookie = '';
  const r = await realFetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: USERS[role], password: 'Campus@123' }) });
  cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

for (const [role, routes] of Object.entries(ROUTES)) {
  describe(`pages render for ${role}`, () => {
    for (const route of routes) {
      it(route, async () => {
        if (!alive) throw new Error(`API not reachable at ${BASE}. Start it first (cd server && npm start) and make sure the database is set up.`);
        await signIn(role);
        const errors = [];
        const spy = vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.map(String).join(' ')));
        const { default: App } = await import('./App.jsx');
        const { AuthProvider } = await import('./lib/auth.jsx');
        const { ToastProvider } = await import('./components/ui.jsx');
        const { container } = render(<MemoryRouter initialEntries={[route]}><AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider></MemoryRouter>);
        await waitFor(() => expect(container.querySelector('h1')).not.toBeNull(), { timeout: 8000 });
        // wait until every spinner is gone, so data-dependent rendering is actually exercised
        await waitFor(() => expect(container.textContent).not.toMatch(/Loading…|Loading QR…|Starting CampusOps/), { timeout: 8000 });
        const text = container.textContent;
        expect(text).not.toMatch(/do not have access to this page/);
        expect(text).not.toMatch(/Something went wrong/);
        expect(container.querySelector('[role=alert]')?.textContent || '').toBe('');
        spy.mockRestore();
        expect(errors.filter((e) => !/act\(|not wrapped in act|ReactDOMTestUtils/.test(e))).toEqual([]);
        cleanup();
      });
    }
  });
}
