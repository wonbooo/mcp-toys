import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { createBridge } from '../../bridge';
import type { PetConfig } from '../../config';
import { useSettings } from '../../settings/useSettings';
import type { EnvironmentFacts } from '../../types';
import { useVoice } from '../../voice/useVoice';
import { DeskPanel } from '../panel/DeskPanel';
import { useTodos } from '../panel/useTodos';
export type ChatDraft = { input: string; images: string[]; only: boolean };
export type ChatSession = {
  config: PetConfig;
  draft: ChatDraft;
  facts: EnvironmentFacts | null;
  marketLine: string;
  foreground: { process: string; title: string } | null;
};
const query = new URLSearchParams(window.location.search);
const topic = `deskling-chat-${query.get('owner')}-${query.get('pack')}`;
const noop = () => {};
export function ChatWindow() {
  const { settings, ready, save } = useSettings();
  const todos = useTodos(true);
  const [session, setSession] = useState<ChatSession>();
  const [channel, setChannel] = useState<BroadcastChannel>();
  const voice = useVoice(settings, true, noop);
  useEffect(() => {
    const bus = new BroadcastChannel(topic);
    setChannel(bus);
    bus.onmessage = (e) => {
      if (e.data.kind === 'session') setSession(e.data.value);
    };
    bus.postMessage({ kind: 'ready' });
    return () => bus.close();
  }, []);
  if (!ready || !session || !channel) return <div className="cute p-4">正在连接原对话…</div>;
  const { config } = session;
  return (
    <DeskPanel
      open
      standalone
      initial={session.draft}
      owner={query.get('owner') ?? 'pet'}
      config={config}
      settings={settings}
      voice={voice}
      isDesktop
      onClose={() => void getCurrentWindow().close()}
      onVoiceToggle={() =>
        void save({
          ...settings,
          voice: { ...settings.voice, speakChat: !settings.voice.speakChat },
        })
      }
      onOpenHistory={() => void invoke('open_history', { pack: config.pack, petName: config.name })}
      foreground={session.foreground}
      playAction={(name) => channel.postMessage({ kind: 'action', name })}
      onWorkStatus={noop}
      onNotify={(title, text) => {
        if (settings.behavior.notifications) void createBridge().notify(title, text);
      }}
      todos={todos}
      environment={{ facts: session.facts }}
      marketLine={session.marketLine}
    />
  );
}
