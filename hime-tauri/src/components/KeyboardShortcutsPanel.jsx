import React, { useState } from 'react';
import keybindings from '../keybindings';
import './KeyboardShortcutsPanel.css';

const KeyboardShortcutsPanel = ({ isOpen, onClose }) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = keybindings
    .map(category => ({
      ...category,
      shortcuts: category.shortcuts.filter(s => 
        s.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.keys.toLowerCase().includes(searchQuery.toLowerCase())
      )
    }))
    .filter(category => category.shortcuts.length > 0);

  const totalShortcuts = filtered.reduce((sum, cat) => sum + cat.shortcuts.length, 0);

  if (!isOpen) return null;

  return (
    <div className="shortcuts-overlay" onClick={onClose}>
      <div className="shortcuts-panel" onClick={e => e.stopPropagation()}>
        <div className="shortcuts-header">
          <h2>Keyboard Shortcuts</h2>
          <input
            type="text"
            placeholder="Search shortcuts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="shortcuts-search"
          />
          <button className="shortcuts-close" onClick={onClose}>×</button>
        </div>

        <div className="shortcuts-content">
          {filtered.length === 0 ? (
            <p className="shortcuts-empty">No shortcuts found</p>
          ) : (
            <table className="shortcuts-table">
              <tbody>
                {filtered.map(category => (
                  <React.Fragment key={category.category}>
                    <tr className="shortcuts-category">
                      <td colSpan={2}>
                        <h3>{category.category}</h3>
                      </td>
                    </tr>
                    {category.shortcuts.map(shortcut => (
                      <tr key={shortcut.keys} className={`shortcuts-row implemented-${shortcut.implemented}`}>
                        <td className="shortcuts-keys">
                          <kbd>{shortcut.keys.split('+').map(k => <span key={k}>{k}</span>)}</kbd>
                        </td>
                        <td className="shortcuts-desc">{shortcut.description}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="shortcuts-footer">
          <span>{totalShortcuts} shortcuts</span>
          <button className="shortcuts-button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export default KeyboardShortcutsPanel;
