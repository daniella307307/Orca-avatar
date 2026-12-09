import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useOverlays } from '../../design/overlays';
import { useMusePreferences } from '../customization/preferences';
import { FloatingMuse } from './FloatingMuse';

vi.mock('../MuseSurface', () => ({ MuseSurface: () => <div data-testid="surface" /> }));

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <FloatingMuse />
    </MemoryRouter>,
  );

describe('FloatingMuse', () => {
  beforeEach(() => {
    useMusePreferences.setState({ floating: 'compact', dock: 'right' });
    useOverlays.setState({ open: 0 });
  });

  it('expands, minimizes, hides and restores', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: /open muse/i }));
    expect(screen.getByRole('link', { name: /enter her world/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /hide muse/i }));
    expect(screen.queryByTestId('surface')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /show muse/i }));
    expect(screen.getByTestId('surface')).toBeTruthy();
  });

  it('steps aside and stops rendering while a dialog is open', () => {
    renderAt('/');
    act(() => useOverlays.setState({ open: 1 }));
    expect(screen.queryByTestId('surface')).toBeNull();
    expect(screen.getByLabelText(/digital twin/i).hasAttribute('inert')).toBe(true);
  });

  it('is absent inside her own world', () => {
    renderAt('/muse');
    expect(screen.queryByLabelText(/digital twin/i)).toBeNull();
  });
});
