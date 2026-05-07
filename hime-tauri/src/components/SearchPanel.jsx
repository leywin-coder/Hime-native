function SearchPanel({
  query,
  results,
  options = {},
  replaceText = '',
  replacePreview = [],
  onQueryChange,
  onOptionsChange,
  onReplaceTextChange,
  onRunSearch,
  onPreviewReplace,
  onApplyReplace,
  onOpenFile,
}) {
  const updateOption = (key, value) => onOptionsChange?.({ ...options, [key]: value });
  const applyWithConfirmation = () => {
    const fileCount = new Set(replacePreview.map(match => match.path)).size;
    if (window.confirm(`Apply ${replacePreview.length} replacements across ${fileCount} files?`)) onApplyReplace?.();
  };

  return (
    <div className="side-panel-content">
      <h3>SEARCH</h3>
      <div className="panel-row">
        <input
          value={query}
          onChange={e => onQueryChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onRunSearch(); }}
          placeholder="Search project..."
        />
        <button onClick={onRunSearch}>Go</button>
      </div>
      <div className="panel-row" title="Search options">
        <label><input type="checkbox" checked={!!options.caseSensitive} onChange={e => updateOption('caseSensitive', e.target.checked)} /> Aa</label>
        <label><input type="checkbox" checked={!!options.wholeWord} onChange={e => updateOption('wholeWord', e.target.checked)} /> Word</label>
        <label><input type="checkbox" checked={!!options.regex} onChange={e => updateOption('regex', e.target.checked)} /> Regex</label>
      </div>
      <div className="panel-row">
        <input value={options.include || ''} onChange={e => updateOption('include', e.target.value)} placeholder="Include glob, e.g. src/**/*.jsx" />
      </div>
      <div className="panel-row">
        <input value={options.exclude || ''} onChange={e => updateOption('exclude', e.target.value)} placeholder="Exclude glob, e.g. *.lock,dist/*" />
      </div>
      <div className="panel-row">
        <input value={replaceText} onChange={e => onReplaceTextChange?.(e.target.value)} placeholder="Replace preview text..." />
        <button onClick={onPreviewReplace}>Preview</button>
      </div>
      {replacePreview.length > 0 && (
        <div className="panel-list">
          <div className="panel-section-header">
            <strong>Replace preview ({replacePreview.length})</strong>
            <button className="danger-button" onClick={applyWithConfirmation}>Apply all</button>
          </div>
          <div className="panel-empty">Review each preview below before applying. Use include/exclude globs above to narrow edits.</div>
          {replacePreview.map((match, index) => (
            <div key={`replace:${match.path}:${match.line}:${index}`} className="panel-item" onClick={() => onOpenFile(match.path)}>
              <strong>{match.path}:{match.line}:{match.column}</strong>
              <span>- {match.before}</span>
              <span>+ {match.after}</span>
            </div>
          ))}
        </div>
      )}
      <div className="panel-list">
        {results.length === 0 && <div className="panel-empty">Search supports regex, case, whole word, and include/exclude globs. Backend search is required in desktop mode.</div>}
        {results.map((match, index) => (
          <div key={`${match.path}:${match.line}:${index}`} className="panel-item" onClick={() => onOpenFile(match.path)}>
            <strong>{match.path}:{match.line}:{match.column}</strong>
            <span>{match.preview}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default SearchPanel;
