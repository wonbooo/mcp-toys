import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { PetConfig } from '../../config';
import type { WorkStatus } from '../../engine/work-status';
import type { AppSettings } from '../../settings/types';
import type { EnvironmentStore, TodoStore } from '../../types';
import { useStt } from '../../voice/useStt';
import { ChatMessageView } from '../chat/ChatMessageView';
import type { ChatDraft } from '../chat/ChatWindow';
import { memoryCandidate, planContext } from '../chat/context';
import { loadMemes, type MemeInfo, memeUrl, parseMeme } from '../chat/memes';
import { previewRequest, type Snapshot } from '../chat/preview';
import {
  type AiEvent,
  type ChatMessage,
  type ChatResult,
  imageToDataUrl,
  type MemoryEntry,
  newId,
  parseAction,
  parseMemories,
  type RenderedMessage,
  stripTags,
  systemPrompt,
} from '../chat/types';

type VoiceApi = {
  voices: { id: string; name: string; tag: string }[];
  status: string;
  error: string;
  speaking: boolean;
  speak: (text: string, options?: { force?: boolean }) => Promise<boolean>;
  stop: () => void;
};

const HEAD_BTN =
  'rounded-md px-2 py-0.5 text-[19px] leading-none text-[rgba(43,43,43,0.5)] hover:bg-black/[0.06] hover:text-[#2b2b2b]';

export function DeskPanel({
  open,
  standalone = false,
  initial,
  owner,
  config,
  settings,
  voice,
  isDesktop,
  onClose,
  onVoiceToggle,
  onOpenHistory,
  foreground,
  playAction,
  onWorkStatus,
  onNotify,
  todos,
  environment,
  marketLine,
}: {
  open: boolean;
  standalone?: boolean;
  initial?: ChatDraft;
  owner?: string;
  config: PetConfig;
  settings: AppSettings;
  voice: VoiceApi;
  isDesktop: boolean;
  onClose: () => void;
  onVoiceToggle: () => void;
  onOpenHistory: () => void;
  foreground: { process: string; title: string } | null;
  playAction: (name: string) => void;
  onWorkStatus: (status: WorkStatus | null) => void;
  onNotify: (title: string, body: string) => void;
  todos: TodoStore;
  environment: Pick<EnvironmentStore, 'facts'>;
  marketLine: string;
}) {
  const [messages, setMessages] = useState<RenderedMessage[]>([]);
  const [input, setInput] = useState(initial?.input ?? '');
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [pendingImages, setPendingImages] = useState<string[]>(initial?.images ?? []);
  const [memes, setMemes] = useState<MemeInfo[]>([]);

  const logEl = useRef<HTMLDivElement>(null);
  const inputEl = useRef<HTMLTextAreaElement>(null);
  const fileEl = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const activeRequest = useRef<string | null>(null);
  const stoppingRef = useRef(false);
  const streamRef = useRef('');
  const pendingRef = useRef<string[]>(initial?.images ?? []);

  const log = useCallback(
    (tag: string, data: Record<string, unknown>) => {
      if (!isDesktop) return;
      const line = JSON.stringify({ tag, t: Date.now(), ...data });
      void invoke('debug_log', { line }).catch(() => {});
    },
    [isDesktop],
  );

  const stt = useStt(isDesktop, log);
  const voiceOnRef = useRef(settings.voice.enabled);
  voiceOnRef.current = settings.voice.enabled;
  const speakChatRef = useRef(settings.voice.speakChat);
  speakChatRef.current = settings.voice.speakChat;

  const scroll = useCallback(() => {
    const el = logEl.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    void loadMemes().then(setMemes);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: messages 用来在消息更新时触发滚动
  useEffect(() => {
    if (!follow.current) setUnread(true);
    scroll();
  }, [messages, scroll]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputEl.current?.focus());
  }, [open]);

  const addError = useCallback((text: string) => {
    setMessages((prev) => [...prev, { id: newId(), role: 'assistant', text, error: true }]);
  }, []);

  const syncPending = useCallback((next: string[]) => {
    pendingRef.current = next;
    setPendingImages(next);
  }, []);

  const addPending = useCallback(
    (url: string) => {
      if (pendingRef.current.length >= 4) {
        addError('一次最多 4 张图片。');
        return;
      }
      syncPending([...pendingRef.current, url]);
    },
    [addError, syncPending],
  );

  const attachFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        addError('只支持图片文件。');
        return;
      }
      if (pendingRef.current.length >= 4) {
        addError('一次最多 4 张图片。');
        return;
      }
      if (file.size > 10_000_000) {
        addError('图片太大（单张上限 10MB）。');
        return;
      }
      try {
        const url = await imageToDataUrl(file);
        addPending(url);
        log('image-attach', { bytes: url.length, count: pendingRef.current.length });
      } catch (error) {
        addError(`读取图片失败：${String(error)}`);
      }
    },
    [addError, addPending, log],
  );

  const onFiles = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      for (const file of files) void attachFile(file);
    },
    [attachFile],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (item?.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            void attachFile(file);
            return;
          }
        }
      }
    },
    [attachFile],
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const file = event.dataTransfer?.files?.[0];
      if (file) void attachFile(file);
    },
    [attachFile],
  );

  const [only, setOnly] = useState(initial?.only ?? false);
  const [expanded, setExpanded] = useState(standalone);
  const session = useRef({
    config,
    draft: { input, images: pendingImages, only },
    marketLine,
    foreground,
    facts: environment.facts,
  });
  session.current = {
    config,
    draft: { input, images: pendingImages, only },
    marketLine,
    foreground,
    facts: environment.facts,
  };
  const bus = useRef<BroadcastChannel | null>(null);
  const [historyRevision, reloadHistory] = useState(0);
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    if (!owner || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(`deskling-chat-${owner}-${config.pack}`);
    bus.current = channel;
    channel.onmessage = (e) => {
      const value = e.data;
      if (value.kind === 'changed' && !busyRef.current) reloadHistory((v) => v + 1);
      if (!standalone && value.kind === 'action') playAction(value.name);
      if (!standalone && value.kind === 'ready')
        channel.postMessage({ kind: 'session', value: session.current });
      if (value.kind === 'draft' && !busyRef.current) {
        setInput(value.input);
        setOnly(value.only);
        if (
          value.images.length !== pendingRef.current.length ||
          value.images.some((url: string, i: number) => url !== pendingRef.current[i])
        )
          syncPending(value.images);
      }
    };
    return () => {
      channel.close();
      bus.current = null;
    };
  }, [owner, config.pack, standalone, playAction, syncPending]);
  useEffect(() => {
    if (standalone) bus.current?.postMessage({ kind: 'draft', input, only, images: pendingImages });
  }, [standalone, input, only, pendingImages]);
  useEffect(() => {
    if (!standalone && owner && open)
      bus.current?.postMessage({ kind: 'draft', input, only, images: pendingImages });
  }, [open, owner, standalone, input, only, pendingImages]);

  const [operation, setOperation] = useState<{ text: string; id: string; stamp: number } | null>(
    null,
  );
  const [summary, setSummary] = useState('');
  const [snapshot, bind] = useState<Snapshot>();
  const sequence = useRef(0);
  const generation = useRef(0);
  const [preparing, prepare] = useState(false);
  const setPreview = useCallback((_empty: string) => {
    sequence.current++;
    bind(undefined);
    prepare(false);
  }, []);
  const preview = snapshot?.description;
  useEffect(() => {
    if (!isDesktop) return;
    const invalidate = (e: { payload: string | null }) => {
      if (e.payload && e.payload !== config.pack) return;
      generation.current++;
      setPreview('');
      setMessages([]);
      setSummary('');
      setUndo('');
      localIds.current.clear();
      setCandidate('');
      setRetry(null);
      reloadHistory((v) => v + 1);
    };
    const sub = listen<string | null>('history-invalidated', invalidate);
    const edited = listen<string | null>('history-edited', invalidate);
    return () => {
      void edited.then((dispose) => dispose());
      void sub.then((dispose) => dispose());
    };
  }, [isDesktop, config.pack, setPreview]);
  const [candidate, setCandidate] = useState('');
  const [undo, setUndo] = useState('');
  const [retry, setRetry] = useState<{ text: string; images: string[]; only: boolean } | null>(
    null,
  );
  const follow = useRef(true);
  const localIds = useRef(new Set<string>());
  const plan = planContext(settings, only);
  useEffect(() => {
    if (!settings.behavior.longTermMemory || only) setCandidate('');
  }, [settings.behavior.longTermMemory, only]);
  const context = useCallback(
    async (visibleText: string) => {
      const plan = planContext(settings, only);
      if (only) return { plan, system: '只按当前这条消息回答。' };
      const foregroundLine =
        foreground && plan.foreground
          ? `主人现在的前台应用：${foreground.process}${
              settings.pet.foreground.shareTitle && foreground.title
                ? `（${foreground.title}）`
                : ''
            }。`
          : '';
      const memories = plan.memories
        ? await invoke<MemoryEntry[]>('memory_search', { query: visibleText, limit: 6 }).catch(
            () => [],
          )
        : [];
      const memoryBlock =
        memories.length > 0
          ? `\n\n【长期记忆】你记得这些（可能和当前对话相关；合适时自然使用，不要逐条复述）：\n${memories
              .map((memory) => `- ${memory.text}`)
              .join('\n')}`
          : '';
      const system = systemPrompt(
        config,
        plan.todos ? todos.items : [],
        plan.weather ? environment.facts : null,
        settings.chat.memes ? memes : [],
        plan.toolsEnabled,
        foregroundLine,
        plan.memories,
        plan.market ? marketLine : '',
      );

      return { plan, system: system + memoryBlock };
    },
    [settings, only, foreground, config, todos.items, environment.facts, memes, marketLine],
  );
  const saveMemory = async () => {
    if (!plan.memories || !candidate.trim()) return;
    try {
      const entry = await invoke<MemoryEntry>('memory_add', {
        text: candidate.trim(),
        source: 'manual',
      });
      setCandidate('');
      setUndo(entry.id);
    } catch (e) {
      addError(String(e));
    }
  };
  const send = useCallback(async () => {
    if (busyRef.current || preparing) return;
    const current = generation.current;
    const text = input.trim();
    const images = [...pendingRef.current];
    if (!text && images.length === 0) return;
    if (!isDesktop) {
      addError('AI 聊天只在桌面版可用。');
      return;
    }
    const visibleText = text || '看看这个';

    if (
      snapshot &&
      (snapshot.pack !== config.pack ||
        snapshot.text !== visibleText ||
        JSON.stringify(snapshot.images) !== JSON.stringify(images) ||
        JSON.stringify(snapshot.plan) !== JSON.stringify(planContext(settings, only)))
    ) {
      setPreview('');
      addError('预览后内容或权限已变化，请重新查看');
      return;
    }
    voice.stop();
    follow.current = true;
    setPreview('');
    setRetry(null);
    setOnly(false);
    setInput('');
    syncPending([]);
    const userId = newId();
    const assistantId = newId();
    localIds.current.add(userId);
    localIds.current.add(assistantId);
    let changed = false;
    let frame: number | undefined;
    setMessages((prev) => [
      ...prev,
      {
        id: userId,
        role: 'user',
        text: visibleText,
        images: images.length > 0 ? images : undefined,
      },
      { id: assistantId, role: 'assistant', text: '…', pending: true },
    ]);
    streamRef.current = '';
    busyRef.current = true;
    stoppingRef.current = false;
    setBusy(true);
    setStopping(false);
    onWorkStatus('thinking');
    log('chat-send', { chars: visibleText.length, images: images.length });

    try {
      const channel = new Channel<AiEvent>();
      channel.onmessage = (event) => {
        if (event.kind === 'delta' && !stoppingRef.current) {
          streamRef.current += event.text;
          if (frame === undefined)
            frame = requestAnimationFrame(() => {
              frame = undefined;
              const clean = stripTags(streamRef.current) || '…';
              setMessages((prev) =>
                prev.map((message) =>
                  message.id === assistantId && message.pending
                    ? { ...message, text: clean }
                    : message,
                ),
              );
            });
        } else if (event.kind === 'tool') {
          if (event.state === 'done' && ['add_todo', 'complete_todo'].includes(event.name)) {
            try {
              const receipt = JSON.parse(event.detail || '{}');
              if (receipt.ok && receipt.todo) {
                changed = true;
                setOperation({
                  ...receipt.todo,
                  text: (event.name === 'add_todo' ? '已新增 ' : '已完成 ') + receipt.todo.text,
                });
                void todos.refresh();
              }
            } catch {
              changed = true;
              void todos.refresh();
            }
          }
          onWorkStatus(event.state === 'call' ? 'working' : 'result');
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    tools: [
                      ...(message.tools ?? []),
                      { name: event.name, state: event.state, detail: event.detail },
                    ],
                  }
                : message,
            ),
          );
        }
      };
      const { system, plan } = snapshot ?? (await context(visibleText));
      if (current !== generation.current) return;
      if (stoppingRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, pending: false, text: '已停止发送' } : m,
          ),
        );
        setRetry({ text, images, only });
        onWorkStatus(null);
        return;
      }
      activeRequest.current = assistantId;
      const result = await invoke<ChatResult>('ai_chat', {
        requestId: assistantId,
        previewRevision: snapshot?.previewRevision,
        settingsRevision: snapshot?.settingsRevision,
        modelRevision: snapshot?.modelRevision,
        onEvent: channel,
        pack: config.pack,
        message: visibleText,
        system,
        images,
        ...plan,
      });
      if (current !== generation.current) return;
      bus.current?.postMessage({ kind: 'changed' });
      const pair = result.history.slice(-2);
      for (const m of pair) localIds.current.add(m.id);
      const memePool = settings.chat.memes ? await loadMemes() : [];
      const parsed = parseMeme(result.text, memePool);
      const clean = stripTags(parsed.text);
      if (result.todosChanged && clean.includes('后续回复失败'))
        setSummary(pair[1]?.receipts?.join('\n') ?? '');
      const finalText = result.cancelled
        ? clean
          ? `${clean}\n（已停止）`
          : parsed.meme
            ? ''
            : '（已停止）'
        : clean || (parsed.meme ? '' : '（空回复）');
      setMessages((prev) =>
        prev.map((message) =>
          message.id === userId
            ? { ...message, id: pair[0]?.id ?? userId }
            : message.id === assistantId
              ? {
                  ...message,
                  id: pair[1]?.id ?? assistantId,
                  text: finalText,
                  images: parsed.meme ? [memeUrl(parsed.meme.file)] : message.images,
                  pending: false,
                  actions: true,
                  usage: result.usage,
                }
              : message,
        ),
      );
      if (!result.cancelled) {
        onWorkStatus('success');
        if (!document.hasFocus()) {
          onNotify(`${config.name} 回复了`, clean.slice(0, 100) || '打开聊天面板看看');
        }
        if (plan.memories) setCandidate(memoryCandidate(visibleText, parseMemories(result.text)));
        const action = parseAction(result.text, config.animations.clicks);
        if (action) playAction(action);
        if (clean && voiceOnRef.current && speakChatRef.current) void voice.speak(clean);
      } else {
        onWorkStatus(null);
      }
      if (result.todosChanged) todos.refresh();
      log('chat-done', { cancelled: result.cancelled, chars: clean.length });
    } catch (error) {
      if (current !== generation.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setMessages((prev) =>
        prev.map((item) =>
          item.id === assistantId
            ? { ...item, text: `出错了：${message}`, error: true, pending: false }
            : item,
        ),
      );
      if (changed) {
        void todos.refresh();
        addError('工具已运行，请先核对待办，避免重复执行');
      } else setRetry({ text, images, only });
      onWorkStatus('error');
      log('chat-error', { message });
    } finally {
      if (frame !== undefined) cancelAnimationFrame(frame);
      activeRequest.current = null;
      busyRef.current = false;
      stoppingRef.current = false;
      setBusy(false);
      setStopping(false);
      requestAnimationFrame(() => inputEl.current?.focus());
    }
  }, [
    input,
    isDesktop,
    addError,
    voice,
    syncPending,
    log,
    config,
    playAction,
    onWorkStatus,
    onNotify,
    settings,
    only,
    context,
    snapshot,
    preparing,
    setPreview,
    todos,
  ]);

  const stop = useCallback(async () => {
    if (!busyRef.current || stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    voice.stop();
    try {
      if (activeRequest.current) await invoke('ai_cancel', { requestId: activeRequest.current });
    } catch {
      /* 命令失败时等流自然结束 */
    }
  }, [voice]);

  // 打开时加载历史；关闭时收设置面板、停朗读。
  useEffect(() => {
    void historyRevision;
    if (!open) {
      voice.stop();
      return;
    }
    if (!isDesktop) return;
    let alive = true;
    void (async () => {
      try {
        const atStart = new Set<string>();
        if (busyRef.current) for (const id of localIds.current) atStart.add(id);
        const existing = new Set(localIds.current);
        const history = await invoke<ChatMessage[]>('ai_history', { pack: config.pack });
        const memePool = settings.chat.memes ? await loadMemes() : [];
        const rendered: RenderedMessage[] = [];
        for (let index = 0; index < history.length; index += 1) {
          const message = history[index];
          if (!message) continue;
          const urls: string[] = [...(message.images ?? [])];
          const parsed =
            message.role === 'assistant'
              ? parseMeme(message.content, memePool)
              : { text: message.content };
          if (parsed.meme) urls.push(memeUrl(parsed.meme.file));
          rendered.push({
            id: message.id,
            role: message.role,
            text: [stripTags(parsed.text), ...(message.receipts ?? [])].join('\n'),
            images: urls.length > 0 ? urls : undefined,
            actions: message.role === 'assistant',
            usage: message.usage,
          });
        }
        if (!alive) return;
        const persisted = new Set(history.map((m) => m.id));
        setMessages((prev) => [
          ...rendered,
          ...prev.filter(
            (m) =>
              !persisted.has(m.id) &&
              (atStart.has(m.id) ||
                m.pending ||
                m.error ||
                (localIds.current.has(m.id) && !existing.has(m.id))),
          ),
        ]);
      } catch (error) {
        if (alive) {
          setMessages((prev) => [
            ...prev,
            {
              id: newId(),
              role: 'assistant',
              text: `读取聊天记录失败：${String(error)}`,
              error: true,
            },
          ]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, isDesktop, voice.stop, settings.chat.memes, config.pack, historyRevision]);

  const copyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      log('message-copy', { chars: text.length });
    },
    [log],
  );

  const totalUsage = messages.reduce((sum, message) => sum + (message.usage?.totalTokens ?? 0), 0);
  const estimatedUsage = messages.some((message) => message.usage?.estimated);
  return (
    <div
      id="chat"
      style={expanded ? { height: 'calc(100vh - 24px)' } : undefined}
      className="cute-card cute pointer-events-auto absolute inset-x-3 top-3 z-[8] flex h-[320px] flex-col overflow-hidden text-[14px]"
      hidden={!open}
    >
      <div className="flex h-[40px] shrink-0 items-center gap-1.5 border-b border-black/[0.08] px-3">
        <span className="flex-1 text-[15px] font-semibold text-[#2b2b2b]">
          {`和 ${config.name} 聊天`}
        </span>
        {settings.chat.showUsage && totalUsage > 0 && (
          <span
            id="chat-usage"
            className="shrink-0 text-[10px] tabular-nums text-[rgba(43,43,43,0.4)]"
            title="本次对话累计 token（≈ 表示按字数估算）"
          >
            {estimatedUsage ? '≈ ' : ''}
            {totalUsage} tokens
          </span>
        )}
        <button
          type="button"
          className={HEAD_BTN}
          title={expanded ? '收起对话' : '展开对话'}
          hidden={standalone}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '↙' : '↗'}
        </button>
        {!standalone && isDesktop && owner && typeof BroadcastChannel !== 'undefined' && (
          <button
            type="button"
            title="独立窗口继续聊天"
            disabled={busy}
            className={HEAD_BTN}
            onClick={() =>
              void invoke('open_chat_window', { pack: config.pack })
                .then(onClose)
                .catch((e) => addError(String(e)))
            }
          >
            ⧉
          </button>
        )}
        <button
          id="chat-voice"
          type="button"
          className={HEAD_BTN}
          title={
            settings.voice.enabled && settings.voice.speakChat ? '朗读回复：开' : '朗读回复：关'
          }
          onClick={onVoiceToggle}
        >
          {settings.voice.enabled && settings.voice.speakChat ? '🔊' : '🔇'}
        </button>
        <button
          id="chat-history"
          type="button"
          className={HEAD_BTN}
          title="完整聊天记录"
          onClick={onOpenHistory}
        >
          📜
        </button>
        <button id="chat-close" type="button" className={HEAD_BTN} title="关闭" onClick={onClose}>
          ×
        </button>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col"
        onPaste={onPaste}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <div
          id="chat-log"
          onScroll={(e) => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 55;
            if (follow.current) setUnread(false);
          }}
          ref={logEl}
          className="cute-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2"
        >
          {messages.length === 0 && !busy && (
            <ChatMessageView
              message={{
                id: 'intro',
                role: 'assistant',
                text: `说点什么吧。右键菜单或按 T 都能打开这里。`,
              }}
              onCopy={copyText}
              onSpeak={(text) => void voice.speak(text, { force: true })}
              showUsage={settings.chat.showUsage}
            />
          )}
          {messages.map((message) => (
            <div key={message.id} className="flex flex-col">
              <ChatMessageView
                message={message}
                onCopy={copyText}
                onSpeak={(text) => void voice.speak(text, { force: true })}
                showUsage={settings.chat.showUsage}
              />
              {plan.memories && message.role === 'user' && (
                <button
                  type="button"
                  className="self-end text-[11px] text-[#526887]"
                  onClick={() => setCandidate(message.text.slice(0, 200))}
                >
                  保存为记忆
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 text-xs">
          <label>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => {
                setOnly(e.target.checked);
                setPreview('');
              }}
            />{' '}
            仅发本条（仍存本地）
          </label>
          <button
            type="button"
            disabled={busy || preparing}
            onClick={async () => {
              if (preview) {
                setPreview('');
                return;
              }
              const n = ++sequence.current;
              prepare(true);
              try {
                const text = input.trim() || '看看这个';
                const next = await previewRequest(
                  config.pack,
                  text,
                  pendingImages,
                  await context(text),
                  settings.updatedAt,
                );
                if (n === sequence.current) bind(next);
              } catch (e) {
                addError(String(e));
              } finally {
                if (n === sequence.current) prepare(false);
              }
            }}
          >
            {preparing ? '正在核对…' : preview ? '取消预览' : '查看发送内容'}
          </button>
          {unread && (
            <button
              type="button"
              onClick={() => {
                follow.current = true;
                setUnread(false);
                scroll();
              }}
            >
              有新回复 ↓
            </button>
          )}
          {operation && (
            <div className="flex items-center gap-1">
              <span className="max-w-48 truncate" title={operation.text}>
                {operation.text}
              </span>
              <button
                type="button"
                onClick={() =>
                  void invoke('todos_undo', { id: operation.id, stamp: operation.stamp })
                    .then(() => {
                      setOperation(null);
                      setSummary('');
                      return todos.refresh();
                    })
                    .catch((e) => addError(String(e)))
                }
              >
                撤销此操作
              </button>
            </div>
          )}
          {summary && (
            <button
              type="button"
              disabled={busy || !!input}
              onClick={() => {
                setOnly(true);
                setInput(`仅总结以下已完成的操作，无需重复执行。\n${summary}`);
                setSummary('');
              }}
            >
              继续总结（工具关闭）
            </button>
          )}
          {retry && (
            <button
              type="button"
              disabled={busy || !!input || !!pendingImages.length}
              onClick={() => {
                setInput(retry.text);
                syncPending(retry.images);
                setOnly(retry.only);
                setRetry(null);
              }}
            >
              恢复草稿与附件
            </button>
          )}
          {undo && (
            <button
              type="button"
              onClick={() =>
                void invoke('memory_delete', { id: undo })
                  .then(() => setUndo(''))
                  .catch((e) => addError(String(e)))
              }
            >
              已保存 · 撤销
            </button>
          )}
          {candidate && plan.memories && (
            <>
              <input
                className="cute-input min-w-0 flex-1"
                aria-label="记忆候选"
                value={candidate}
                maxLength={200}
                onChange={(e) => setCandidate(e.target.value)}
              />
              <button type="button" onClick={() => void saveMemory()}>
                确认保存
              </button>
              <button type="button" onClick={() => setCandidate('')}>
                跳过
              </button>
            </>
          )}
        </div>
        {preview && (
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap px-3 text-xs">{preview}</pre>
        )}

        <div
          id="chat-attach-preview"
          className="flex items-center gap-1.5 px-2.5 pt-1"
          hidden={pendingImages.length === 0}
        >
          {pendingImages.map((url, index) => (
            <div key={`${url.slice(-24)}-${index}`} className="relative h-[46px] w-[46px]">
              <img
                src={url}
                alt="待发送的图片"
                className="h-[46px] w-[46px] rounded-md border border-black/[0.1] object-cover"
              />
              <button
                type="button"
                title="移除图片"
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-black/10 bg-white text-[12px] leading-none text-[#2b2b2b]"
                onClick={() => syncPending(pendingRef.current.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </div>
          ))}
        </div>

        {(stt.listening || stt.error) && (
          <div
            id="chat-stt"
            className={`truncate px-3 py-1 text-[11px] ${
              stt.error ? 'text-[#d94f3d]' : 'text-[rgba(43,43,43,0.5)]'
            }`}
            title={stt.error || '正在听…'}
          >
            {stt.error || '正在听……说完停一下就会转成文字'}
          </div>
        )}

        <div className="flex gap-2 border-t border-black/[0.08] px-3 py-2">
          <button
            id="chat-mic"
            type="button"
            title={stt.error || '语音输入'}
            className={`w-8 shrink-0 rounded-lg border text-[14px] ${
              stt.listening
                ? 'border-[#4a7dff] bg-[#4a7dff] text-white'
                : 'border-black/[0.12] bg-white text-[#2b2b2b] hover:bg-black/[0.04]'
            }`}
            disabled={stt.listening}
            onClick={() => {
              void stt.listen().then((text) => {
                if (text) {
                  setInput((value) => (value.trim() ? `${value} ${text}` : text));
                  requestAnimationFrame(() => inputEl.current?.focus());
                }
              });
            }}
          >
            {stt.listening ? '◌' : '🎙'}
          </button>
          <button
            id="chat-attach"
            type="button"
            title="发送图片"
            className="w-8 shrink-0 rounded-lg border border-black/[0.12] bg-white text-[14px] text-[#2b2b2b] hover:bg-black/[0.04]"
            onClick={() => fileEl.current?.click()}
          >
            📎
          </button>
          <textarea
            id="chat-text"
            ref={inputEl}
            rows={1}
            value={input}
            placeholder="说点什么…（Enter 发送，Shift+Enter 换行）"
            className="cute-input max-h-[70px] min-w-0 flex-1 resize-none"
            onChange={(event) => {
              setPreview('');
              setInput(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (!busyRef.current) void send();
              }
            }}
          />
          <button
            id="chat-send"
            type="button"
            className="cute-btn-primary"
            onClick={() => (busy ? void stop() : void send())}
          >
            {busy ? (stopping ? '停止中…' : '停止') : '发送'}
          </button>
        </div>
      </div>

      <input
        id="chat-file"
        ref={fileEl}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={onFiles}
      />
    </div>
  );
}
