import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Loading } from './Async.jsx';
import Layout from './Layout.jsx';

/* Layout route: every page inside it needs a login and is drawn inside the sidebar/top bar layout.
   <Outlet /> is where React Router puts the matching child page (nested routes).
   (The server checks the role again on every API call: this only decides what the screen shows.) */
export default function Protected() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading text="Checking your session..." />;     // after a reload we are still asking the server who this is
  if (!user) return <Navigate to="/login" replace />;
  return <Layout><Outlet /></Layout>;
}

// Nested inside Protected: only the listed roles may open the child pages, others go to the dashboard
export function RequireRole({ roles }) {
  const { user } = useAuth();
  return roles.indexOf(user.role) === -1 ? <Navigate to="/dashboard" replace /> : <Outlet />;
}
