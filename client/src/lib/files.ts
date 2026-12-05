import { getText } from './api';
import { toast } from './store';

/** Save text as a file. On a phone this opens the share sheet (Save to Files, iCloud Drive); elsewhere it downloads. */
export async function saveFile(name: string, text: string, type: string): Promise<boolean> {
  const file = new File([text], name, { type });
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e: any) { if (e?.name === 'AbortError') return false; /* fall through to a normal download */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

/** Fetch an export from the API and hand it to the user as a file. */
export async function downloadApi(path: string, name: string) {
  try {
    const { text, type } = await getText(path);
    await saveFile(name, text, type.split(';')[0]);
  } catch (e: any) { toast.error(e?.message ?? 'Could not create the file'); }
}
