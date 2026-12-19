import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReadAloud } from '../features/voice/ReadAloud.tsx';
import { LanguageProvider, useI18n } from '../shared/i18n.tsx';
import type { Language } from '../../../../packages/contracts/src/language.ts';
import { PhoneBar, useShell, SymbolIcon } from './shell.tsx';
import { QuestionBox, Starters, Welcome } from './Composer.tsx';
import { publicCompanion, sendReceipt } from './send-receipt.ts';
import { ExampleThread } from './ExampleThread.tsx';
import '../shared/taste.css';
import './mobile.css';
import './reply.css';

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
  const [example, setExample] = useState(false);
  return (
    <>
      <PhoneBar
        relay={publicCompanion() ? sendReceipt : undefined}
        lang={lang}
        change={change}
        shell={shell}
        onOverlay={setOverlay}
      >
        <ReadAloud disabled={!value.trim()} text={value} />
        <button type="button" className="plain" disabled={!value} onClick={() => setValue('')}>
          {t('清空输入')}
        </button>
      </PhoneBar>
      <main className="phone-thread">
        <div className="thread-scroll" key={example ? 'example' : 'home'}>
          {example ? <ExampleThread /> : <Welcome />}
        </div>
        {!example && !value.trim() && <Starters onPick={setValue} />}
        <QuestionBox value={value} update={setValue} disabled={overlay}>
          <button
            type="button"
            className="sample-toggle"
            aria-pressed={example}
            onClick={() => setExample(!example)}
          >
            <SymbolIcon name={example ? 'return' : 'sample'} />
            {example ? t('退出示例') : t('示例对话')}
          </button>
        </QuestionBox>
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
