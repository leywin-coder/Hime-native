const ActivityBar = ({
  activePanel,
  sidebarCollapsed,
  isSettingsOpen,
  onTogglePanel,
  onOpenPalette,
  onOpenSettings,
}) => (
  <div className="tool-strip">
    <div
      className={`tool-strip-icon ${activePanel === 'explorer' && !sidebarCollapsed ? 'active' : ''}`}
      title="Explorer / Project Files (Ctrl+B)"
      onClick={() => onTogglePanel('explorer')}
    >
      📁
    </div>
    <div className={`tool-strip-icon ${activePanel === 'search' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('search')} title="Project Search">🔍</div>
    <div className={`tool-strip-icon ${activePanel === 'source' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('source')} title="Source Control">🌿</div>
    <div className={`tool-strip-icon ${activePanel === 'problems' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('problems')} title="Problems">⚠️</div>
    <div className={`tool-strip-icon ${activePanel === 'tasks' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('tasks')} title="Tasks">▶️</div>
    <div className={`tool-strip-icon ${activePanel === 'debug' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('debug')} title="Debugger">🐞</div>
    <div className={`tool-strip-icon ${activePanel === 'ai' && !sidebarCollapsed ? 'active' : ''}`} onClick={() => onTogglePanel('ai')} title="Hime Copilot">✨</div>
    <div className="tool-strip-icon" onClick={() => onOpenPalette('mixed')} title="Quick Open (Ctrl+P)">⌘</div>

    <div style={{ flex: 1 }}></div>
    <div
      className={`tool-strip-icon ${isSettingsOpen ? 'active' : ''}`}
      onClick={onOpenSettings}
      title="Settings (Ctrl+,)"
    >
      ⚙️
    </div>
  </div>
);

export default ActivityBar;
