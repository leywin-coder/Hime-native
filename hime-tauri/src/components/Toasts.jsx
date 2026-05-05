const Toasts = ({ toasts, onDismiss }) => (
  <div className="toast-stack">
    {toasts.map(toast => (
      <div key={toast.id} className={`toast ${toast.type || 'info'}`} onClick={() => onDismiss(toast.id)}>
        <strong>{toast.title}</strong>
        {toast.message && <span>{toast.message}</span>}
      </div>
    ))}
  </div>
);

export default Toasts;
