function SearchPanel({ query, results, onQueryChange, onRunSearch, onOpenFile }) {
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
      <div className="panel-list">
        {results.map((match, index) => (
          <div key={`${match.path}:${match.line}:${index}`} className="panel-item" onClick={() => onOpenFile(match.path)}>
            <strong>{match.path}:{match.line}</strong>
            <span>{match.preview}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default SearchPanel;
