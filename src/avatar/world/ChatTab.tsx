import { useNavigate } from 'react-router-dom';
import { ChatPanel } from '../../companion/chat/ChatPanel';
import type { DesktopCapabilities } from '../../platform';
import s from './MuseWorld.module.css';

/** The same conversation as the floating companion's: main sends every chat event to both windows. */
export function ChatTab({ desktop, twinName }: { desktop: DesktopCapabilities; twinName: string }) {
  const navigate = useNavigate();
  return (
    <div className={s.chatTab}>
      <ChatPanel chat={desktop.chat} assistant={desktop.assistant} twinName={twinName} place="world" voice={{ link: desktop.voice, openSetup: () => navigate('/voice') }} context={desktop.context} focus={{ link: desktop.focus, openSettings: () => navigate('/focus') }} memory={desktop.memory} share={desktop.share} openPrivacy={() => navigate('/privacy')} />
    </div>
  );
}
