export const getIconFromExtension = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  const icons = {
    // Folders
    '': '📁',
    
    // Code
    'rs': '🦀',
    'js': '🧩',
    'jsx': '🧩',
    'ts': '💙',
    'tsx': '💙',
    'py': '🐍',
    'go': '🐹',
    'java': '☕',
    'c': '📜',
    'cpp': '📜',
    'h': '📜',
    'hpp': '📜',
    'php': '🐘',
    'rb': '💎',
    'swift': '🍎',
    'kt': '🤖',
    'scala': '🔥',
    
    // Web
    'html': '🌐',
    'css': '🎨',
    'scss': '🎨',
    'less': '🎨',
    'json': '📋',
    'xml': '📋',
    
    // Config
    'toml': '⚙️',
    'yaml': '⚙️',
    'yml': '⚙️',
    'md': '📝',
    'txt': '📝',
    
    // Images
    'png': '🖼️',
    'jpg': '🖼️',
    'jpeg': '🖼️',
    'gif': '🖼️',
    'svg': '🖼️',
    
    // Binary/Data
    'pdf': '📕',
    'zip': '📦',
    'db': '🗄️',
    
    // Default
    'default': '📄'
  };
  return icons[ext] || icons['default'];
};

export const getLanguageFromExtension = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  switch (ext) {
    case 'rs': return 'rust';
    case 'js': return 'javascript';
    case 'jsx': return 'javascript';
    case 'ts': return 'typescript';
    case 'tsx': return 'typescript';
    case 'html': return 'html';
    case 'css': return 'css';
    case 'json': return 'json';
    case 'md': return 'markdown';
    case 'toml': return 'toml';
    default: return 'plaintext';
  }
};

