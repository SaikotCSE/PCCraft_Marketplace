import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import Modal from './Modal';

const Page = ({ canClose = true }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal open={open} onClose={canClose ? () => setOpen(false) : undefined} title="Delete it?">
        <button>Yes</button>
      </Modal>
    </>
  );
};

const openDialog = async (props) => {
  const user = userEvent.setup();
  const { container } = render(<Page {...props} />);
  await user.click(screen.getByText('Open'));
  return { user, page: container };
};

it('takes the focus and blocks the page behind it', async () => {
  const { page } = await openDialog();
  const dialog = screen.getByRole('dialog', { name: 'Delete it?' });
  expect(document.activeElement).toBe(dialog);
  expect(page.inert).toBe(true);
  expect(document.documentElement.style.overflow).toBe('hidden');
});

it('closes with Esc and gives everything back', async () => {
  const { user, page } = await openDialog();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page.inert).toBe(false);
  expect(document.documentElement.style.overflow).toBe('');
  expect(document.activeElement).toBe(screen.getByText('Open'));
});

it('stays open while it has to', async () => {
  const { user } = await openDialog({ canClose: false });
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it('closes only the dialog on top', async () => {
  const closeFirst = vi.fn();
  const closeSecond = vi.fn();
  render(
    <>
      <Modal open onClose={closeFirst} title="First" />
      <Modal open onClose={closeSecond} title="Second" />
    </>,
  );
  await userEvent.setup().keyboard('{Escape}');
  expect(closeSecond).toHaveBeenCalledOnce();
  expect(closeFirst).not.toHaveBeenCalled();
});
