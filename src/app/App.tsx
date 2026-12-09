import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import HomePage from '../modules/home/HomePage';
import { AppShell } from './AppShell';
import { MODULE_NAMES } from './modules';
import { RouteError } from './RouteError';

const TasksPage = lazy(() => import('../modules/tasks/TasksPage'));
const LibraryPage = lazy(() => import('../modules/library/LibraryPage'));
const NotificationsPage = lazy(() => import('../modules/notifications/NotificationsPage'));
const MuseWorld = lazy(() => import('../avatar/world/MuseWorld'));

const page = (node: React.ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/tasks', element: page(<TasksPage />) },
      { path: '/library', element: page(<LibraryPage />) },
      { path: '/library/:slug', element: page(<LibraryPage />) },
      { path: '/notifications', element: page(<NotificationsPage />) },
      { path: '/muse', element: page(<MuseWorld modules={MODULE_NAMES} />) },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
