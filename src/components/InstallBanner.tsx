import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'lcp-formatter:v1:install-dismissed';

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

export default function InstallBanner() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [installed, setInstalled] = useState<boolean>(isStandalone);
  const [isIOS, setIsIOS] = useState<boolean>(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const iosDevice = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setIsIOS(iosDevice);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (dismissed || installed) return null;
  const showIOSHint = isIOS && !promptEvent;
  if (!promptEvent && !showIOSHint) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors.
    }
  };

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') setInstalled(true);
    setPromptEvent(null);
  };

  return (
    <aside className="border-b border-amber-500/40 bg-amber-400/10 px-3 py-2.5 text-sm text-amber-100 sm:px-5" aria-label="Install app">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2">
        <span className="font-bold text-amber-200">Install FOOM Formatter</span>
        {showIOSHint ? (
          <span>On iPhone or iPad: tap Share, then "Add to Home Screen".</span>
        ) : (
          <span>Add the app to this device for offline NOC use.</span>
        )}
        <span className="ml-auto flex gap-2">
          {promptEvent && (
            <button type="button" onClick={install} className="btn btn-primary">
              Install app
            </button>
          )}
          <button type="button" onClick={dismiss} className="btn btn-ghost">
            Not now
          </button>
        </span>
      </div>
    </aside>
  );
}
