import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout.jsx';
import LoadingScreen from './components/common/LoadingScreen.jsx';
import ProtectedRoute from './routes/ProtectedRoute.jsx';
import useAuth from './hooks/useAuth.js';
import HomePage from './pages/HomePage.jsx';
import EventsPage from './pages/EventsPage.jsx';
import EventDetailsPage from './pages/EventDetailsPage.jsx';
import SignInPage from './pages/SignInPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import ParticipantDashboard from './pages/ParticipantDashboard.jsx';
import MyProfilePage from './pages/MyProfilePage.jsx';
import OrganizerDashboard from './pages/OrganizerDashboard.jsx';
import ManageEventsPage from './pages/ManageEventsPage.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import UsersPage from './pages/UsersPage.jsx';
import JudgeIdentityPage from './pages/JudgeIdentityPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import EventRegistrationsPage from './pages/EventRegistrationsPage.jsx';
import { roleHome } from './utils/routes.js';

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;

  const guestOnly = (page) => user ? <Navigate to={roleHome(user.role)} replace /> : page;
  const protectedPage = (role, page) => (
    <ProtectedRoute role={role}>{page}</ProtectedRoute>
  );

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="events" element={<EventsPage />} />
        <Route path="events/:id" element={<EventDetailsPage />} />
        <Route path="sign-in" element={guestOnly(<SignInPage />)} />
        <Route path="register" element={guestOnly(<RegisterPage />)} />
        <Route path="participant" element={protectedPage('Participant', <ParticipantDashboard />)} />
        <Route path="profile" element={protectedPage('Participant', <MyProfilePage />)} />
        <Route path="organizer" element={protectedPage('Organizer', <OrganizerDashboard />)} />
        <Route path="manage-events" element={protectedPage('Organizer', <ManageEventsPage />)} />
        <Route path="manage-events/:eventId/registrations" element={protectedPage('Organizer', <EventRegistrationsPage />)} />
        <Route path="admin" element={protectedPage('Admin', <AdminDashboard />)} />
        <Route path="admin/events/:eventId/registrations" element={protectedPage('Admin', <EventRegistrationsPage readOnly />)} />
        <Route path="users" element={protectedPage('Admin', <UsersPage />)} />
        <Route path="judge" element={protectedPage('Judge', <JudgeIdentityPage />)} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
