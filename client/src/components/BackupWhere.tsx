import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, CloudUpload, Folder, FolderOpen, Share } from 'lucide-react';
import { markBackup } from '../lib/backup';
import { backupName, backupNow, cleanFolder, closeHandoff, setBackupTarget, useBackupTarget, useHandoff, type BackupMode } from '../lib/backupTarget';
import { useSession } from '../lib/hooks';
import { toast } from '../lib/store';
import { Button, Field, Input, Modal, Segmented, cx } from './ui';

const SNOOZE = 'ledger-backup-where-later';

/** Asked once: where should backups go? Shown after setup, never in the demo. */
export function BackupWherePrompt() {
  const t = useBackupTarget();
  const { data } = useSession();
  const nav = useNavigate();
  const [later, setLater] = useState(() => Boolean(sessionStorage.getItem(SNOOZE)));
  const user = data?.user;
  const open = Boolean(user && !user.is_demo && user.onboarded && !t.chosen && !later);
  const pick = (mode: BackupMode) => {
    setBackupTarget({ mode, chosen: true });
    if (mode === 'folder') nav('/settings?backup=setup');
    else toast.success('Backups will ask for a folder each time');
  };
  return (
    <Modal open={open} onClose={() => { sessionStorage.setItem(SNOOZE, '1'); setLater(true); }} title="Where should backups go?" size="sm"
      description="Your data lives only on this phone, so backups are your safety net. You can change this any time in Settings.">
      <div className="space-y-3 pb-2">
        <Choice icon={<Folder size={20} />} title="A folder in iCloud Drive" badge="Recommended" body="Every backup lands in the folder you name, with no picking. Needs a two minute Shortcut, set up once." onClick={() => pick('folder')} />
        <Choice icon={<Share size={20} />} title="Choose each time" body="Opens Save to Files and you pick the folder. Files remembers the last one you used." onClick={() => pick('ask')} />
      </div>
    </Modal>
  );
}

function Choice({ icon, title, body, badge, onClick, active }: { icon: React.ReactNode; title: string; body: string; badge?: string; onClick: () => void; active?: boolean }) {
  return (
    <button onClick={onClick} className={cx('press w-full text-left rounded-2xl border p-4 flex gap-3.5 items-start transition-colors', active ? 'border-brand bg-brand-soft/60' : 'border-line hover:bg-surface-2')}>
      <span className={cx('size-10 rounded-full grid place-items-center shrink-0', active ? 'bg-brand text-on-brand' : 'bg-brand-soft text-brand')}>{active ? <Check size={18} strokeWidth={3} /> : icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-[15px]">{title}{badge && <span className="text-[10.5px] font-semibold text-brand bg-brand-soft rounded-full px-2 py-0.5">{badge}</span>}</span>
        <span className="block text-[13px] text-muted mt-0.5 leading-snug">{body}</span>
      </span>
      {!active && <ChevronRight size={17} className="text-subtle mt-2.5 shrink-0" />}
    </button>
  );
}

/** The step between the app and Shortcuts: a real tap is needed to open another app. */
export function BackupHandoffHost() {
  const h = useHandoff();
  const [went, setWent] = useState(false);
  useEffect(() => { setWent(false); }, [h]);
  if (!h) return null;
  const parts = h.path.split('/');
  return (
    <Modal open onClose={closeHandoff} title={went ? (h.test ? 'Did it work?' : 'Backup sent') : h.test ? 'Test the Shortcut' : 'Backup ready'} size="sm"
      footer={went ? (h.test
        ? <><Button onClick={() => { closeHandoff(); toast.info('Check the steps in Settings, then test again'); }}>No</Button><Button variant="primary" onClick={() => { setBackupTarget({ tested: true }); closeHandoff(); toast.success('All set. Backups go straight to iCloud Drive'); }}>Yes, it's there</Button></>
        : <Button variant="primary" onClick={closeHandoff}>Done</Button>) : undefined}>
      <div className="pb-2">
        <div className="rounded-2xl bg-surface-2 p-3.5 flex items-start gap-3">
          <FolderOpen size={19} className="text-brand mt-0.5 shrink-0" />
          <p className="text-[13px] leading-snug min-w-0 break-words"><span className="text-muted">iCloud Drive › {parts.slice(0, -1).join(' › ')} ›</span> <b className="font-semibold">{parts[parts.length - 1]}</b></p>
        </div>
        {went ? (
          <p className="text-[14px] text-muted mt-4 leading-relaxed">{h.test ? 'Open the Files app and look in that folder. If the test file is there, every backup will land there too.' : 'Shortcuts drops it into that folder. If it ever does not show up, run Test in Settings to check the Shortcut.'}</p>
        ) : (
          <>
            <a href={h.url} onClick={() => { setWent(true); if (!h.test) markBackup(); }} className="press mt-4 h-12 rounded-2xl bg-pill text-on-pill font-semibold text-[15px] flex items-center justify-center gap-2">
              <CloudUpload size={18} />{h.test ? 'Run the test' : 'Save to iCloud Drive'}
            </a>
            <p className="text-[12.5px] text-muted mt-3 leading-relaxed">This opens Shortcuts for a second. Tap <b className="font-semibold text-ink">◀ Finance Pro</b> at the top left to come back.</p>
          </>
        )}
      </div>
    </Modal>
  );
}

const STEPS = (shortcut: string) => [
  <>Open the <b>Shortcuts</b> app and tap <b>+</b>. Tap the name at the top, choose <b>Rename</b>, and call it <b>{shortcut}</b> exactly.</>,
  <>Tap <b>Add Action</b>, search <b>Get Clipboard</b>, and add it.</>,
  <>Add <b>Save File</b>. Tap the little arrow on it and turn off <b>Ask Where to Save</b>.</>,
  <>Tap the folder it shows (it says <b>Shortcuts</b>) and pick <b>iCloud Drive</b>.</>,
  <>Tap <b>Subpath</b> and choose the variable <b>Shortcut Input</b>. Turn on <b>Overwrite If File Exists</b>.</>,
  <>Optional but wise: add <b>Text</b> with a single space, then <b>Copy to Clipboard</b>. That clears your data off the clipboard.</>,
  <>Tap <b>Done</b>, come back here and tap <b>Test</b>.</>,
];

/** Settings section: pick the mode, name the folder, set up and test the Shortcut. */
export function BackupWhereSettings({ setup }: { setup?: boolean }) {
  const t = useBackupTarget();
  const [folder, setFolder] = useState(t.folder);
  const [showSteps, setShowSteps] = useState(Boolean(setup) || (t.mode === 'folder' && !t.tested));
  useEffect(() => { setFolder(t.folder); }, [t.folder]);
  useEffect(() => { if (setup) { setShowSteps(true); setTimeout(() => document.getElementById('backup-where')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300); } }, [setup]);
  const saveFolder = () => { const f = cleanFolder(folder); if (!f) { setFolder(t.folder); return; } if (f !== t.folder) { setBackupTarget({ folder: f, tested: false }); toast.success(`Backups will go to iCloud Drive › ${f.split('/').join(' › ')}`); } setFolder(f); };

  return (
    <div id="backup-where" className="mt-4 rounded-2xl border border-line p-4 scroll-mt-20">
      <p className="text-sm font-medium">Where backups go</p>
      <p className="text-xs text-muted mt-0.5 mb-3">Used by Back up now, the backup banner and the reminder.</p>
      <div className="space-y-2.5">
        <Choice active={t.mode === 'folder'} icon={<Folder size={18} />} title="A folder in iCloud Drive" body={t.mode === 'folder' ? `iCloud Drive › ${t.folder.split('/').join(' › ')}` : 'Saves straight into a folder you name, through a Shortcut.'} onClick={() => { setBackupTarget({ mode: 'folder', chosen: true }); if (!t.tested) setShowSteps(true); }} />
        <Choice active={t.mode === 'ask'} icon={<Share size={18} />} title="Choose each time" body="Save to Files, and you pick the folder." onClick={() => setBackupTarget({ mode: 'ask', chosen: true })} />
      </div>

      {t.mode === 'folder' && (
        <div className="mt-4 space-y-4 anim-up">
          <Field label="Folder in iCloud Drive" hint="Use / for a folder inside a folder, like Documents/Finance Pro. It is created if it does not exist.">
            <Input value={folder} onChange={(e) => setFolder(e.target.value)} onBlur={saveFolder} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} placeholder="Finance Pro Backups" maxLength={120} autoCapitalize="words" />
          </Field>
          <div>
            <p className="text-[13px] font-medium mb-1.5">Files</p>
            <Segmented value={t.keep} onChange={(keep) => setBackupTarget({ keep })} options={[{ value: 'dated', label: 'Keep all' }, { value: 'latest', label: 'Replace' }]} />
            <p className="text-xs text-muted mt-1.5">{t.keep === 'dated' ? 'A new dated file each time.' : 'One file, replaced each time.'} Next: <span className="text-ink">{backupName(t.keep)}</span></p>
          </div>

          <div className="rounded-2xl bg-surface-2 p-3.5">
            <button onClick={() => setShowSteps(!showSteps)} className="w-full flex items-center justify-between text-left">
              <span className="text-sm font-medium flex items-center gap-2">{t.tested ? <><Check size={15} className="text-pos" strokeWidth={3} />Shortcut is set up</> : 'Set up the Shortcut (once)'}</span>
              <ChevronRight size={16} className={cx('text-subtle transition-transform', showSteps && 'rotate-90')} />
            </button>
            {showSteps && (
              <ol className="mt-3 space-y-2.5 text-[13px] leading-relaxed list-decimal pl-5 marker:text-subtle marker:font-semibold [&_b]:font-semibold">
                {STEPS(t.shortcut).map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { saveFolder(); backupNow({ test: true }); }}>Test</Button>
            <Button variant="primary" icon={<CloudUpload size={15} />} onClick={() => { saveFolder(); backupNow(); }}>Back up now</Button>
          </div>
          <p className="text-xs text-muted leading-relaxed">Why a Shortcut? Apple doesn't let web apps write into iCloud Drive folders on their own. The Shortcut does the saving, and the folder name comes from here, so you can change it without touching the Shortcut.</p>
        </div>
      )}
    </div>
  );
}
