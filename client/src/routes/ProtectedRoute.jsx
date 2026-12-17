import { Navigate } from 'react-router-dom';
import useAuth from '../hooks/useAuth.js';
import { roleHome } from '../utils/routes.js';

export default function ProtectedRoute({ role, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/sign-in" replace />;
  if (user.role !== role) return <Navigate to={roleHome(user.role)} replace />;
  return children;
}
