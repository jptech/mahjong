/** Headings have a face of their own in Chinese. Text drawn on a canvas must wait for it by hand. */
import { lang } from './index.ts';

/** For `ctx.font` and `document.fonts`, in step with `--display` in styles.css. */
export const displayFamily = (): string => (lang.value === 'zh' ? '"Noto Serif SC", "Kaisei Decol", serif' : '"Kaisei Decol", serif');

/** A file per language, so only the one in use is fetched. Resolves even if it cannot be. */
export async function loadDisplayFont(): Promise<void> {
  const sample = lang.value === 'zh' ? '局' : 'E';
  await document.fonts.load(`700 40px ${displayFamily()}`, sample).catch(() => []);
}
