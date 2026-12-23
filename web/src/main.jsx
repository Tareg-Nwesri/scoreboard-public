import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import './styles/tokens.css';
import './styles/base.css';
import { I18nProvider } from './i18n.js';

// Each screen is its own chunk, so the overlay and the referee pad load only what they need.
const Login = lazy(() => import('./pages/admin/Login.jsx'));
const AdminLayout = lazy(() => import('./pages/admin/Layout.jsx'));
const LiveControl = lazy(() => import('./pages/admin/LiveControl.jsx'));
const Matches = lazy(() => import('./pages/admin/Matches.jsx'));
const Teams = lazy(() => import('./pages/admin/Teams.jsx'));
const Criteria = lazy(() => import('./pages/admin/Criteria.jsx'));
const Referees = lazy(() => import('./pages/admin/Referees.jsx'));
const History = lazy(() => import('./pages/admin/History.jsx'));
const Settings = lazy(() => import('./pages/admin/Settings.jsx'));
const Events = lazy(() => import('./pages/admin/Events.jsx'));
const Operator = lazy(() => import('./pages/Operator.jsx'));
const Referee = lazy(() => import('./pages/Referee.jsx'));
const Public = lazy(() => import('./pages/Public.jsx'));
const Overlay = lazy(() => import('./pages/Overlay.jsx'));
const Board = lazy(() => import('./pages/Board.jsx'));
const AdminBoard = lazy(() => import('./pages/admin/Board.jsx'));
const Draw = lazy(() => import('./pages/admin/Draw.jsx'));
const DrawScreen = lazy(() => import('./pages/DrawScreen.jsx'));
const Finals = lazy(() => import('./pages/admin/Finals.jsx'));
const BracketScreen = lazy(() => import('./pages/BracketScreen.jsx'));

// The Cloudflare public mirror build (VITE_MIRROR=1) has the viewer screens only: read-only.
const MIRROR = import.meta.env.VITE_MIRROR === '1';

function MirrorApp() {
  return (
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/live/:slug" element={<Public />} />
          <Route path="/embed/:slug" element={<Public compact />} />
          <Route path="/overlay/:slug" element={<Overlay />} />
          <Route path="/overlay/:slug/board" element={<Board obs />} />
          <Route path="/board/:slug" element={<Board />} />
          <Route path="*" element={<p style={{ padding: 24, fontFamily: 'var(--font-body)' }}>404</p>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

function App() {
  if (MIRROR) return <MirrorApp />;
  return (
    <BrowserRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/admin/login" element={<Login />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<LiveControl mode="admin" />} />
            <Route path="matches" element={<Matches />} />
            <Route path="teams" element={<Teams />} />
            <Route path="criteria" element={<Criteria />} />
            <Route path="referees" element={<Referees />} />
            <Route path="history" element={<History />} />
            <Route path="history/:matchId" element={<History />} />
            <Route path="board" element={<AdminBoard />} />
            <Route path="draw" element={<Draw />} />
            <Route path="finals" element={<Finals />} />
            <Route path="settings" element={<Settings />} />
            <Route path="events" element={<Events />} />
          </Route>
          <Route path="/admin/dock" element={<AdminLayout dock />}>
            <Route index element={<LiveControl mode="admin" />} />
          </Route>
          <Route path="/dock" element={<Navigate to="/admin/dock" replace />} />
          <Route path="/op/:secret?" element={<Operator />} />
          <Route path="/r/:secret?" element={<Referee />} />
          <Route path="/live/:slug" element={<Public />} />
          <Route path="/embed/:slug" element={<Public compact />} />
          <Route path="/overlay/:slug" element={<Overlay />} />
          <Route path="/overlay/:slug/board" element={<Board obs />} />
          <Route path="/overlay/:slug/draw" element={<DrawScreen obs />} />
          <Route path="/draw/:slug" element={<DrawScreen />} />
          <Route path="/overlay/:slug/bracket" element={<BracketScreen obs />} />
          <Route path="/bracket/:slug" element={<BracketScreen />} />
          <Route path="/board/:slug" element={<Board />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
