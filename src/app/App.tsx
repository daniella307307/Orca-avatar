import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { useTwinName } from '../me/profile';
import { platform } from '../platform';
import MePage from '../modules/me/MePage';
import { AppShell } from './AppShell';
import { MODULE_NAMES } from './modules';
import { RouteError } from './RouteError';

const DiaryPage = lazy(() => import('../modules/diary/DiaryPage'));
const DreamsPage = lazy(() => import('../modules/dreams/DreamsPage'));
const InboxPage = lazy(() => import('../modules/inbox/InboxPage'));
const MuseWorld = lazy(() => import('../avatar/world/MuseWorld'));
const ShortcutPage = lazy(() => import('./ShortcutPage'));
const VoicePage = lazy(() => import('../voice/VoicePage'));
const PrivacyPage = lazy(() => import('../context/PrivacyPage'));
const MemoryPage = lazy(() => import('../context/MemoryPage'));
const FocusPage = lazy(() => import('../focus/FocusPage'));

const page = (node: React.ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

function TwinWorld() {
  return <MuseWorld modules={MODULE_NAMES} twinName={useTwinName()} />;
}

const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <MePage /> },
      { path: '/diary', element: page(<DiaryPage />) },
      { path: '/dreams', element: page(<DreamsPage />) },
      { path: '/inbox', element: page(<InboxPage />) },
      { path: '/muse', element: page(<TwinWorld />) },
      // The GNOME shortcut confirmation exists only in the desktop app; in a browser this path is not found.
      ...(platform.kind === 'desktop' ? [{ path: '/shortcut', element: page(<ShortcutPage link={platform.desktop.shortcut} />) }] : []),
      ...(platform.kind === 'desktop' ? [{ path: '/voice', element: page(<VoicePage link={platform.desktop.voice} />) }] : []),
      ...(platform.kind === 'desktop' ? [{ path: '/privacy', element: page(<PrivacyPage link={platform.desktop.context} voice={platform.desktop.voice} />) }] : []),
      ...(platform.kind === 'desktop' ? [{ path: '/focus', element: page(<FocusPage link={platform.desktop.focus} />) }] : []),
      ...(platform.kind === 'desktop' ? [{ path: '/memory', element: page(<MemoryPage memory={platform.desktop.memory} context={platform.desktop.context} chat={platform.desktop.chat} />) }] : []),
    ],
  },
]);

// Main opens pages itself: a reminder notification's click opens the inbox.
if (platform.kind === 'desktop') platform.desktop.onNavigate((route) => void router.navigate(route));

export function App() {
  return <RouterProvider router={router} />;
}
