function GitPanel({ files, diffText, onRefresh, onLoadDiff }) {
  return (
    <div className="side-panel-content">
      <h3>SOURCE CONTROL</h3>
      <button onClick={onRefresh}>Refresh</button>
      <div className="panel-list">
        {files.length === 0 && <div className="panel-empty">No changes or not a git repo</div>}
        {files.map(file => (
          <div key={file.path} className="panel-item" onClick={() => onLoadDiff(file.path)}>
            <strong>{file.status || 'M'} · {file.path}</strong>
          </div>
        ))}
      </div>
      {diffText && <pre className="diff-preview">{diffText}</pre>}
    </div>
  );
}

export default GitPanel;
