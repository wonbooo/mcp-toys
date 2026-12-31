import { createRoot } from 'react-dom/client';
import { registerDiagnostics } from './diagnostics';
import '@fontsource/zcool-qingke-huangyou/400.css';
import './index.css';
import { registerVoiceProviders } from './voice/register';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

registerVoiceProviders();

const isTauri = '__TAURI_INTERNALS__' in window;
const queryView = new URLSearchParams(window.location.search).get('view');

async function boot(): Promise<void> {
  let view = queryView;
  if (!view && isTauri) {
    try {
      // 设置/记录窗口由 Rust 动态创建，用窗口 label 决定渲染哪一页。
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      view = getCurrentWindow().label;
    } catch {
      view = 'pet';
    }
  }
  if (isTauri) registerDiagnostics(view ?? 'pet');
  const Root = createRoot(root as HTMLElement);
  if (view === 'chat') {
    const { ChatWindow } = await import('./ui/chat/ChatWindow');
    Root.render(<ChatWindow />);
    return;
  }
  if (view === 'settings') {
    const { SettingsApp } = await import('./settings/SettingsApp');
    Root.render(<SettingsApp />);
    return;
  }
  if (view === 'history') {
    const { HistoryApp } = await import('./history/HistoryApp');
    Root.render(<HistoryApp />);
    return;
  }
  if (view === 'setup') {
    const { SetupApp } = await import('./setup/SetupApp');
    Root.render(<SetupApp />);
    return;
  }
  const { App } = await import('./App');
  Root.render(<App windowLabel={view ?? 'pet'} />);
}

void boot();
