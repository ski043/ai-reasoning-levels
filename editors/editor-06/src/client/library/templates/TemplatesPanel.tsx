import { BookmarkPlus, LayoutTemplate } from 'lucide-react';
import { useCommand } from '../../edit/commands';
import { Button, EmptyState, Panel } from '../../ui';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { search } from '../common/search';
import { Shelves } from '../common/Shelves';
import { templates } from '../catalogue/templates';
import { TemplateTile } from './TemplateTile';

/** Intros, outros and lower thirds that people saved from a timeline, for all their projects. */
export function TemplatesPanel() {
  const all = templates.use(), [query, setQuery] = useRemembered('templates.query', ''), shown = search(all, query, (t) => ({ name: t.name }));
  return (
    <Panel title="Templates" scroll={false} actions={all.length > 0 && <SaveButton />} bar={all.length > 0 && <PanelSearch value={query} onChange={setQuery} placeholder="Search templates" />}>
      {all.length
        ? <Shelves id="templates" minWidth={118} query={query} noun="template" onClearQuery={() => setQuery('')} sections={[{ title: 'My templates', content: shown.map((t) => <TemplateTile key={t.id} template={t} />) }]} />
        : <EmptyState icon={LayoutTemplate} title="Keep what you use in every video" detail="Select an intro, an outro or a lower third on the timeline, with its titles, pictures and sounds, and save it here. One click then adds it to any project." action={<SaveButton large />} />}
    </Panel>
  );
}

function SaveButton({ large }: { large?: boolean }) {
  const save = useCommand('save-template');
  return <Button size={large ? undefined : 's'} icon={BookmarkPlus} title={save.enabled ? 'Save the selected items as a template' : 'Select something on the timeline first'} disabled={!save.enabled} onClick={save.run}>Save selection</Button>;
}
