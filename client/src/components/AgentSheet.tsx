import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Check, RotateCcw, Sparkles, Square, Undo2 } from 'lucide-react';
import { answerConfirm, MODELS, newChat, saveKey, saveModel, send, stop, undoAction, useAgent, useAgentSettings } from '../lib/agent';
import { closeAgent, useUi } from '../lib/store';
import { Button, cx, Input, Modal, Select } from './ui';

const IDEAS = [
  'Add $25 to entertainment and make it repeat monthly',
  'How much did I spend on food this month?',
  'Change my last gas charge to $48',
  'Set my groceries budget to $400',
];

/** Paste a key once. It stays on this phone and is never part of a backup. */
export function AgentKeyForm({ onDone }: { onDone?: () => void }) {
  const { key, model } = useAgentSettings();
  const [v, setV] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Claude runs on your own Anthropic account, so there is nothing extra to subscribe to. Paste a key from <span className="font-medium text-ink">console.anthropic.com</span> (Settings, API keys). It is saved on this phone only and goes straight to Anthropic, never through anyone else. Each request costs a fraction of a cent.</p>
      <Input type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={key ? 'Key saved. Paste a new one to replace it' : 'sk-ant-...'} value={v} onChange={(e) => setV(e.target.value)} aria-label="Anthropic API key" />
      <div>
        <p className="text-[13px] font-medium mb-1.5">Model</p>
        <Select value={model} onChange={(e) => saveModel(e.target.value)} aria-label="Model">{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}, {m.note}</option>)}</Select>
      </div>
      <p className="text-xs text-subtle">To answer, Claude sees your account and category names and only the transactions it looks up for that question.</p>
      <div className="flex gap-2 justify-end">
        {key && <Button size="sm" onClick={() => { saveKey(''); onDone?.(); }}>Remove key</Button>}
        <Button variant="primary" size="sm" disabled={!v.trim().startsWith('sk-')} onClick={() => { saveKey(v); setV(''); onDone?.(); }}>Save key</Button>
      </div>
    </div>
  );
}

/** The Claude button opens this: tell it what to do in plain words. */
export function AgentSheet() {
  const { agent } = useUi();
  const { key } = useAgentSettings();
  const s = useAgent();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [setup, setSetup] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const refresh = () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [s.items.length, s.busy, s.confirm, agent]);
  useEffect(() => { if (!agent) setSetup(false); }, [agent]);

  const go = (t = text) => { if (!t.trim() || s.busy) return; setText(''); send(t, refresh); if (field.current) field.current.style.height = ''; };
  const showSetup = !key || setup;

  return (
    <Modal open={agent} onClose={closeAgent} title="Claude" description={showSetup ? undefined : 'Tell me what to add, change or look up'}
      footer={showSetup ? undefined : (
        <form className="w-full flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <textarea ref={field} rows={1} value={text} placeholder="Ask Claude…" aria-label="Message Claude" enterKeyHint="send"
            onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }}
            className="flex-1 resize-none rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[15px] leading-snug max-h-[120px] focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15" />
          {s.busy
            ? <button type="button" onClick={stop} aria-label="Stop" className="press size-11 shrink-0 rounded-full bg-surface-2 border border-line grid place-items-center"><Square size={15} fill="currentColor" /></button>
            : <button type="submit" aria-label="Send" disabled={!text.trim()} className="press size-11 shrink-0 rounded-full bg-pill text-on-pill grid place-items-center disabled:opacity-40"><ArrowUp size={20} strokeWidth={2.5} /></button>}
        </form>
      )}>
      {showSetup ? (
        <div className="pb-4">
          <div className="size-12 rounded-2xl bg-brand-soft text-brand grid place-items-center mb-3"><Sparkles size={22} /></div>
          <p className="font-semibold mb-1">Set up Claude</p>
          <AgentKeyForm onDone={() => setSetup(false)} />
        </div>
      ) : (
        <div className="min-h-[38dvh] py-1 space-y-2.5">
          {!s.items.length && (
            <div className="pt-2 pb-1">
              <div className="size-12 rounded-2xl bg-brand-soft text-brand grid place-items-center mb-3"><Sparkles size={22} /></div>
              <p className="font-semibold">What should I do?</p>
              <p className="text-sm text-muted mt-0.5 mb-3">I can add things, change them, make them repeat, and answer questions about your spending.</p>
              <div className="flex flex-col gap-2">{IDEAS.map((i) => <button key={i} onClick={() => go(i)} className="press text-left text-sm rounded-2xl border border-line bg-surface-2/60 px-3.5 py-2.5">{i}</button>)}</div>
            </div>
          )}
          {s.items.map((i) => i.kind === 'user' ? (
            <div key={i.id} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-pill text-on-pill px-3.5 py-2 text-[15px]">{i.text}</p></div>
          ) : i.kind === 'assistant' ? (
            <div key={i.id} className="flex"><p className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-2 text-[15px]">{i.text}</p></div>
          ) : i.kind === 'action' ? (
            <div key={i.id} className="flex items-center gap-2.5 rounded-2xl border border-brand/30 bg-brand-soft/60 pl-3 pr-2 py-2">
              <span className="size-6 shrink-0 rounded-full bg-brand text-white grid place-items-center"><Check size={14} strokeWidth={3} /></span>
              <p className={cx('flex-1 text-sm font-medium', i.undone && 'line-through text-muted')}>{i.text}</p>
              {i.undo && !i.undone && <button onClick={() => undoAction(i.id, refresh)} className="press h-8 px-2.5 rounded-full text-[13px] font-semibold text-brand inline-flex items-center gap-1"><Undo2 size={14} />Undo</button>}
            </div>
          ) : (
            <p key={i.id} className="rounded-2xl border border-neg/30 bg-neg/10 px-3.5 py-2 text-sm text-neg">{i.text}</p>
          ))}
          {s.confirm && (
            <div className="rounded-2xl border border-line bg-surface-2 p-3.5">
              <p className="text-sm font-medium">{s.confirm.text}</p>
              <div className="flex gap-2 mt-3"><Button size="sm" className="flex-1" onClick={() => answerConfirm(false)}>Keep it</Button><Button size="sm" variant="danger" className="flex-1" onClick={() => answerConfirm(true)}>Delete</Button></div>
            </div>
          )}
          {s.busy && !s.confirm && <p className="text-sm text-muted flex items-center gap-2 px-1" aria-live="polite"><span className="inline-flex gap-1">{[0, 1, 2].map((d) => <span key={d} className="size-1.5 rounded-full bg-subtle animate-pulse" style={{ animationDelay: d * 150 + 'ms' }} />)}</span>{s.step}</p>}
          {!!s.items.length && !s.busy && (
            <div className="flex justify-center gap-2 pt-1">
              <button onClick={newChat} className="press h-8 px-3 rounded-full text-[13px] text-muted inline-flex items-center gap-1.5"><RotateCcw size={13} />New chat</button>
              <button onClick={() => setSetup(true)} className="press h-8 px-3 rounded-full text-[13px] text-muted">Key and model</button>
            </div>
          )}
          <div ref={end} />
        </div>
      )}
    </Modal>
  );
}
