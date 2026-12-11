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
  student: ['/timetable', '/results', '/groups', '/groups/1', '/notices', '/complaints', '/profile', '/', '/gate-pass', '/gate-pass?tab=new', '/latecomers', '/rooms', '/events', '/events?tab=registrations', '/events/1', '/notifications', '/profile'],
  faculty: ['/timetable', '/results', '/groups', '/groups/1', '/notices', '/', '/gate-pass', '/gate-pass?tab=history', '/latecomers', '/rooms', '/bookings', '/bookings?tab=mine', '/bookings?tab=calendar', '/events', '/events?tab=mine', '/events?tab=attendance', '/complaints', '/complaints?tab=mine', '/complaints/1', '/notifications', '/profile'],
  hod: ['/timetable', '/results', '/groups', '/groups/3', '/notices', '/', '/gate-pass', '/latecomers', '/latecomers?tab=repeat', '/rooms', '/bookings', '/bookings?tab=approvals', '/events', '/events?tab=approvals', '/events/2', '/complaints', '/complaints?tab=report', '/movements'],
  security: ['/groups', '/notices', '/profile', '/', '/scan', '/movements', '/latecomers', '/rooms', '/bookings', '/complaints'],
  campus_admin: ['/timetable', '/results', '/groups', '/notices', '/', '/gate-pass', '/scan', '/movements', '/latecomers', '/latecomers?tab=repeat', '/rooms', '/bookings', '/bookings?tab=approvals', '/bookings?tab=all', '/events', '/events?tab=approvals', '/events?tab=mine', '/complaints', '/complaints/2', '/complaints?tab=report'],
  event_coordinator: ['/timetable', '/groups', '/notices', '/', '/rooms', '/bookings', '/bookings?tab=new', '/events', '/events?tab=mine', '/events?tab=attendance', '/events/1', '/complaints'],
  maintenance: ['/groups', '/notices', '/', '/complaints', '/complaints/1', '/rooms'],
  super_admin: ['/admin?tab=activity', '/timetable', '/results', '/groups', '/notices', '/', '/admin', '/admin?tab=departments', '/admin?tab=geofence', '/latecomers', '/rooms', '/bookings', '/events', '/complaints', '/movements'],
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

describe('interaction', () => {
  it('faculty can open an assessment and sees the marks entry grid', async () => {
    if (!alive) throw new Error('API not reachable');
    await signIn('faculty');
    const { default: App } = await import('./App.jsx');
    const { AuthProvider } = await import('./lib/auth.jsx');
    const { ToastProvider } = await import('./components/ui.jsx');
    const { fireEvent } = await import('@testing-library/react');
    render(<MemoryRouter initialEntries={['/results']}><AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider></MemoryRouter>);
    const btn = await screen.findAllByRole('button', { name: /Enter marks|^View$/ }, { timeout: 8000 });
    fireEvent.click(btn[0]);
    await waitFor(() => expect(screen.getByText(/Roll no/)).toBeTruthy(), { timeout: 8000 });
    expect(document.body.textContent).toMatch(/Machine Learning|Data Analytics/);
    cleanup();
  }, 30000);
});
