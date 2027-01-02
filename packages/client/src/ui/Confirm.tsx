/** A question before something that cannot be undone. The browser's own would stop the page, and with it a table it hosts. */
import { useEffect, useRef } from 'preact/hooks';

export function Confirm({ title, text, yes, no, onYes, onNo }: { title: string; text: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  /** Answered already. The dialog reports that it is closed a moment later, which is not a second answer. */
  const answered = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // closing gives the focus back to what opened it
    return () => {
      answered.current = true;
      dialog?.close();
    };
  }, []);
  return (
    <dialog ref={ref} class="plaque confirm" aria-labelledby="confirm-title" onClose={() => answered.current || onNo()} onKeyDown={(e) => e.stopPropagation()}>
      <h3 id="confirm-title">{title}</h3>
      <p>{text}</p>
      <div class="confirm-actions">
        <button class="btn" autoFocus onClick={onNo}>{no}</button>
        <button class="btn danger" onClick={onYes}>{yes}</button>
      </div>
    </dialog>
  );
}
