/**
 * The cross of every panel, in its top right corner. The row has no height, so the content keeps its
 * place, and it sticks to the top: a long panel is closed from anywhere.
 */
export function PanelClose({ label = 'Fermer', onClose }: { label?: string; onClose: () => void }) {
  return (
    <div className="panel-close-row">
      <button type="button" className="panel-close" aria-label={label} onClick={onClose}>
        ×
      </button>
    </div>
  );
}
