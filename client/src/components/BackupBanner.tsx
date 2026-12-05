import { useState } from 'react';
import { CloudUpload, X } from 'lucide-react';
import { api } from '../lib/api';
import { markBackup, snoozeBackup, useBackupStatus } from '../lib/backup';
import { saveFile } from '../lib/files';
import { useAction } from '../lib/hooks';
import { toast } from '../lib/store';

/** Shows on the Plan page when a backup is due. The data lives on this phone, so this is the safety net. */
export function BackupBanner() {
  const { due, days, overdueBy } = useBackupStatus();
  const [gone, setGone] = useState(false);
  const save = useAction(async () => {
    const data = await api.get<any>('/settings/export');
    const ok = await saveFile(`finance-pro-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
    if (ok) { markBackup(); toast.success('Backup saved'); }
  });
  if (!due || gone) return null;
  return (
    <div className="rounded-[22px] bg-warn-soft border border-warn/20 p-4 flex items-start gap-3 anim-up">
      <span className="size-10 rounded-full bg-warn/15 text-warn grid place-items-center shrink-0"><CloudUpload size={19} /></span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[15px]">Time for a backup</p>
        <p className="text-[13px] text-muted mt-0.5">{days === null ? 'Nothing saved off this phone yet.' : `Last one was ${days} day${days === 1 ? '' : 's'} ago.`} Your data lives only here{overdueBy > 7 ? ', and it has been a while' : ''}. Takes five seconds: tap, then Save to Files.</p>
        <div className="flex gap-2 mt-3">
          <button onClick={() => save.mutate()} disabled={save.isPending} className="press h-9 rounded-full px-4 text-sm font-semibold bg-pill text-on-pill">{save.isPending ? 'Saving…' : 'Back up now'}</button>
          <button onClick={() => { snoozeBackup(2); setGone(true); }} className="press h-9 rounded-full px-4 text-sm font-medium text-muted">Remind me later</button>
        </div>
      </div>
      <button onClick={() => { snoozeBackup(7); setGone(true); }} className="text-subtle p-1 -mr-1" aria-label="Dismiss for a week"><X size={16} /></button>
    </div>
  );
}
