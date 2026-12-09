import { useEffect, useMemo, type DependencyList } from 'react';

interface Disposable {
  dispose(): void;
}

/**
 * useMemo for GPU resources passed as props. R3F only disposes objects it
 * created from JSX, so anything built by hand must be released here.
 */
export function useDisposable<T extends Disposable | Record<string, Disposable>>(factory: () => T, deps: DependencyList): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(factory, deps);
  useEffect(
    () => () => {
      if (typeof (value as Disposable).dispose === 'function') (value as Disposable).dispose();
      else Object.values(value as Record<string, Disposable>).forEach((v) => v.dispose());
    },
    [value],
  );
  return value;
}
