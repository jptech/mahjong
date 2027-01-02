/** Choose the language of the game. Each is named in itself, so nobody has to read another to find theirs. */
import { lang, LANGUAGES, setLang } from '../i18n/index.ts';

export function LanguageSwitch() {
  return (
    <div class="language" role="group" aria-label="Language / 语言">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M3 12h18M12 3q-8 9 0 18M12 3q8 9 0 18" />
      </svg>
      {LANGUAGES.map((l) => (
        <button key={l.id} type="button" lang={l.tag} aria-pressed={lang.value === l.id} onClick={() => setLang(l.id)}>
          {l.name}
        </button>
      ))}
    </div>
  );
}
