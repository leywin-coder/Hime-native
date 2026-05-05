const Toasts = ({ toasts, onDismiss }) => (
  <div className="toast-stack">
    {toasts.map(toast => (
      <div key={toast.id} className={`toast ${toast.type || 'info'}`} onClick={() => onDismiss(toast.id)}>
        <strong>{toast.title}</strong>
        {toast.message && <span>{toast.message}</span>}
        {toast.action && (
          <button
            className="toast-action"
            onClick={(event) => {
              event.stopPropagation();
              toast.action.onClick?.();
              onDismiss(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        )}
      </div>
    ))}
  </div>
);

export default Toasts;
