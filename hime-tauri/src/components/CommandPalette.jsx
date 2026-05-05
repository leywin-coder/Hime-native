import { useEffect, useMemo, useRef, useState } from "react";

const CommandPalette = ({ isOpen, onClose, files, commands, onSelect, mode }) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  const filteredItems = useMemo(() => {
    const commandItems = commands.map(command => ({ ...command, type: 'command', category: command.label.split(':')[0] || 'Commands' }));
    const fileItems = files.map(file => ({ type: 'file', label: file.split('/').pop(), detail: file, path: file, icon: '📄', category: 'Files' }));
    const sourceItems = mode === 'commands' ? commandItems : [...commandItems, ...fileItems];
    if (!query) return sourceItems.slice(0, 20);
    const lowQuery = query.toLowerCase();
    return sourceItems
      .filter(item => `${item.label} ${item.detail || ''}`.toLowerCase().includes(lowQuery))
      .sort((a, b) => {
        const aName = a.label.toLowerCase();
        const bName = b.label.toLowerCase();
        const aStarts = aName.startsWith(lowQuery);
        const bStarts = bName.startsWith(lowQuery);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        if (a.type === 'command' && b.type !== 'command') return -1;
        if (a.type !== 'command' && b.type === 'command') return 1;
        return (a.detail || a.label).length - (b.detail || b.label).length;
      })
      .slice(0, 20);
  }, [files, commands, mode, query]);

  useEffect(() => {
    if (isOpen) {
      setQuery(mode === 'commands' ? '' : '');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen, mode]);

  const runSelected = (item) => {
    if (!item) return;
    if (item.type === 'command') item.action();
    else onSelect(item.path);
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      setSelectedIndex(prev => (prev + 1) % Math.max(1, filteredItems.length));
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
      e.preventDefault();
    } else if (e.key === "Enter") {
      runSelected(filteredItems[selectedIndex]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="command-palette-overlay" onClick={onClose}>
      <div className="command-palette" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="command-palette-input"
          placeholder={mode === 'commands' ? 'Run command (Ctrl+Shift+P)' : 'Search files and commands (Ctrl+P)'}
          value={query}
          onChange={e => { setQuery(e.target.value); setSelectedIndex(0); }}
          onKeyDown={handleKeyDown}
        />
        <div className="command-palette-list">
          {filteredItems.map((item, index) => (
            <div
              key={`${item.type}:${item.detail || item.label}`}
              className={`command-palette-item ${index === selectedIndex ? 'selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => runSelected(item)}
            >
              <span style={{ fontSize: '14px' }}>{item.icon || (item.type === 'command' ? '⚡' : '📄')}</span>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span className="file-name"><span className="palette-category">{item.category}</span>{item.label}</span>
                <span className="file-path">{item.detail || (item.type === 'command' ? 'Command' : item.path)}</span>
              </div>
            </div>
          ))}
          {filteredItems.length === 0 && (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--disabled-text)', fontSize: '12px' }}>
              No commands or files matching "{query}"
            </div>
          )}
        </div>
      </div>
    </div>
  );
};


export default CommandPalette;
