import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import p from '../modules/pages.module.css';

/** Shown when a route fails, including a lazy chunk that could not be fetched. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className={p.page} role="alert">
      <h1 className={p.title}>{notFound ? 'Page not found' : 'Something went wrong'}</h1>
      <p className={p.muted}>{notFound ? 'That page does not exist in ORCA.' : 'This part of ORCA failed to load. Check your connection and try again.'}</p>
      <div style={{ display: 'flex', gap: 12 }}>
        {!notFound && <a href={window.location.href}>Reload</a>}
        <Link to="/">Go home</Link>
      </div>
    </div>
  );
}
