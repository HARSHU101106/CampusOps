import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import QrScanner from './QrScanner.jsx';

const scannerStart = vi.hoisted(() => vi.fn());

vi.mock('html5-qrcode', () => ({
  Html5Qrcode: class {
    constructor(id) { this.id = id; }
    async start() { scannerStart(document.getElementById(this.id).classList.contains('hidden')); }
    async stop() {}
    clear() {}
  },
}));

it('keeps the scanner target visible while the camera initializes', async () => {
  render(<QrScanner onCode={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start camera' }));
  await waitFor(() => expect(scannerStart).toHaveBeenCalledWith(false));
  expect(screen.getByRole('button', { name: 'Stop camera' })).toBeTruthy();
});
