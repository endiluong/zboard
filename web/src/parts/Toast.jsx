// A short message at the bottom. toast: { text, action: { label, run } or null }.
export default function Toast({ toast, onClose }) {
  return (
    <div className="toast" role="status">
      {toast.text}
      {toast.action && (
        <button
          className="toast-action"
          onClick={() => {
            toast.action.run();
            onClose();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
