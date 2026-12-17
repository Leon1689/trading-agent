import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReadAloud } from '../features/voice/ReadAloud.tsx';
import { LanguageProvider, useI18n } from '../shared/i18n.tsx';
import type { Language } from '../../../../packages/contracts/src/language.ts';
import { PhoneBar, useShell } from './shell.tsx';
import { QuestionBox, Starters } from './Composer.tsx';
import './mobile.css';

function Home({
  lang,
  change,
}: {
  lang: Language;
  change: (language: Language) => void;
}): ReactNode {
  const t = useI18n();
  const shell = useShell();
  const [value, setValue] = useState('');
  const [overlay, setOverlay] = useState(false);
  return (
    <>
      <PhoneBar lang={lang} change={change} shell={shell} onOverlay={setOverlay}>
        <ReadAloud disabled={!value.trim()} text={value} />
        <button type="button" className="plain" disabled={!value} onClick={() => setValue('')}>
          {t('清空输入')}
        </button>
      </PhoneBar>
      <main className="phone-thread">
        <div className="thread-scroll">
          {!value.trim() ? (
            <Starters onPick={setValue} />
          ) : (
            <div className="start">
              <img src="./icon-192.png" width="72" height="72" alt="" />
            </div>
          )}
        </div>
        <QuestionBox value={value} update={setValue} disabled={overlay} />
      </main>
    </>
  );
}
function App(): ReactNode {
  const [lang, change] = useState<Language>('zh');
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  }, [lang]);
  return (
    <LanguageProvider language={lang}>
      <Home lang={lang} change={change} />
    </LanguageProvider>
  );
}
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
