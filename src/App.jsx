import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ToastProvider } from './components/Toast.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import Protected, { RequireRole } from './components/Protected.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Documents from './pages/Documents.jsx';
import Requests from './pages/Requests.jsx';
import Announcements from './pages/Announcements.jsx';
import Shared from './pages/Shared.jsx';
import SharePage from './pages/SharePage.jsx';
import Activity from './pages/Activity.jsx';
import Users from './pages/Users.jsx';

// HashRouter keeps the URLs simple (#/dashboard) and needs no server configuration.
export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/share/:token" element={<SharePage />} />
          {/* Nested routes: one guarded layout, many pages inside it */}
          <Route element={<Protected />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/announcements" element={<Announcements />} />
            <Route path="/shared" element={<Shared />} />
            <Route path="/activity" element={<Activity />} />
            <Route element={<RequireRole roles={['Admin']} />}>
              <Route path="/users" element={<Users />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  );
}
