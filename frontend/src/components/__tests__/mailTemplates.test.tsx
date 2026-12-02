import {useState} from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import MailTemplates from '../MailTemplates';
import type {MailTemplate} from '../../types';

vi.mock('../HiringTemplateSettings', () => ({HiringTemplateSettings: () => null}));

it('creates and deletes a custom mail template', () => {
  function Harness() {
    const [templates, setTemplates] = useState<MailTemplate[]>([]);
    return <MailTemplates templates={templates}
      onSaveTemplate={template => setTemplates(previous => [...previous, template])}
      onDeleteTemplate={id => setTemplates(previous => previous.filter(template => template.id !== id))}/>;
  }
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<Harness/>);
  fireEvent.click(screen.getByRole('button', {name: 'Custom Template'}));
  fireEvent.click(screen.getByRole('button', {name: 'Save'}));
  expect(screen.getByRole('group', {name: 'Templates'})).toHaveTextContent('New Custom Template');
  fireEvent.click(screen.getByRole('button', {name: 'Delete'}));
  expect(screen.getByRole('group', {name: 'Templates'})).not.toHaveTextContent('New Custom Template');
  vi.mocked(window.confirm).mockRestore();
});
