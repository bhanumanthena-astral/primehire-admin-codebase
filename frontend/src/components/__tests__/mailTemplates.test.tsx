import {useState} from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import MailTemplates from '../MailTemplates';
import type {MailTemplate} from '../../types';
import {AssessmentMailPicker} from '../AssessmentMailPicker';

it('previews both assessment window times in IST', () => {
  render(<AssessmentMailPicker templates={[{id:'invite', name:'Invite', subject:'Invitation', body:'Between {{start_time}} and {{end_time}}'} as MailTemplate]}
    value="invite" onChange={()=>{}} fields={{start_time:'2026-12-02T12:30:00Z',end_time:'2026-12-02T13:00:00+00:00'}}/>);
  const preview=screen.getByRole('region', {name:'Template preview'});
  expect(preview).toHaveTextContent('2 Dec 2026, 6:00 pm IST');
  expect(preview).toHaveTextContent('2 Dec 2026, 6:30 pm IST');
});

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
