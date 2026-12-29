import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { Spinner } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Latecomers from './pages/Latecomers.jsx';
import Rooms from './pages/Rooms.jsx';
import Bookings from './pages/Bookings.jsx';
const GatePass = lazy(() => import('./pages/GatePass.jsx'));
const GateScan = lazy(() => import('./pages/GateSecurity.jsx').then((m) => ({ default: m.GateScan })));
const Movements = lazy(() => import('./pages/GateSecurity.jsx').then((m) => ({ default: m.Movements })));
const Events = lazy(() => import('./pages/Events.jsx'));
const EventDetail = lazy(() => import('./pages/EventDetail.jsx'));
import Complaints from './pages/Complaints.jsx';
import ComplaintDetail from './pages/ComplaintDetail.jsx';
import Notifications from './pages/Notifications.jsx';
const Timetable = lazy(() => import('./pages/Timetable.jsx'));
const Results = lazy(() => import('./pages/Results.jsx'));
const Groups = lazy(() => import('./pages/Groups.jsx'));
import Notices from './pages/Notices.jsx';
import Profile from './pages/Profile.jsx';
const Admin = lazy(() => import('./pages/Admin.jsx'));
import { NAV } from './nav.js';

function Guard({ path, children }) {
  const { user } = useAuth();
  const item = NAV.find((n) => n.to === path);
  if (item && !item.roles.includes(user.role)) {
    return (
      <div className="card mx-auto mt-10 max-w-md text-center">
        <h1 className="text-lg font-semibold text-primary">You do not have access to this page</h1>
        <p className="mt-2 text-sm text-ink-soft">Your role does not include this area. Use the menu to go to a page you can open.</p>
      </div>
    );
  }
  return children;
}

export default function App() {
  const { user } = useAuth();
  if (user === undefined) return <Spinner label="Starting CampusOps" />;
  if (!user) return <Login />;
  const g = (path, el) => <Route path={path} element={<Guard path={path}>{el}</Guard>} />;
  return (
    <Suspense fallback={<Spinner />}>
    <Routes>
      <Route element={<Layout />}>
        {g('/', <Dashboard />)}
        {g('/latecomers', <Latecomers />)}
        {g('/rooms', <Rooms />)}
        {g('/bookings', <Bookings />)}
        {g('/gate-pass', <GatePass />)}
        {g('/scan', <GateScan />)}
        {g('/movements', <Movements />)}
        {g('/events', <Events />)}
        <Route path="/events/:id" element={<EventDetail />} />
        {g('/complaints', <Complaints />)}
        {g('/timetable', <Timetable />)}
        {g('/results', <Results />)}
        {g('/groups', <Groups />)}
        <Route path="/groups/:id" element={<Groups />} />
        {g('/notices', <Notices />)}
        <Route path="/complaints/:id" element={<ComplaintDetail />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/profile" element={<Profile />} />
        {g('/admin', <Admin />)}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
