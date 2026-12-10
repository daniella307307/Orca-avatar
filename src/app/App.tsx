import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { useTwinName } from '../me/profile';
import MePage from '../modules/me/MePage';
import { AppShell } from './AppShell';
import { MODULE_NAMES } from './modules';
import { RouteError } from './RouteError';

const DiaryPage = lazy(() => import('../modules/diary/DiaryPage'));
const DreamsPage = lazy(() => import('../modules/dreams/DreamsPage'));
const InboxPage = lazy(() => import('../modules/inbox/InboxPage'));
const MuseWorld = lazy(() => import('../avatar/world/MuseWorld'));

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
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
