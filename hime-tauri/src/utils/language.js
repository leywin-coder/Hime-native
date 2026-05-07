export const getIconFromExtension = (path) => {
  const fileName = path.split(/[\\/]/).pop()?.toLowerCase() || '';
  if (fileName === 'cmakelists.txt') return '🧱';
  if (fileName === 'makefile' || fileName.endsWith('.mk')) return '🛠️';
  const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : fileName;
  const icons = {
    // Folders
    '': '📁',
    
    // Code
    'rs': '🦀',
    'js': 'JS',
    'mjs': 'JS',
    'cjs': 'JS',
    'jsx': '⚛️',
    'ts': 'TS',
    'mts': 'TS',
    'cts': 'TS',
    'tsx': '⚛️',
    'py': '🐍',
    'go': '🐹',
    'java': '☕',
    'c': 'ⓒ',
    'cc': '⚙️',
    'cpp': '⚙️',
    'cxx': '⚙️',
    'c++': '⚙️',
    'h': 'Ⓗ',
    'hh': 'Ⓗ',
    'hpp': 'Ⓗ',
    'hxx': 'Ⓗ',
    'ipp': 'Ⓗ',
    'inl': 'Ⓗ',
    'cmake': '🧱',
    'cmakelists': '🧱',
    'makefile': '🛠️',
    'mk': '🛠️',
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
  const fileName = path.split(/[\\/]/).pop()?.toLowerCase() || '';
  if (fileName === 'cmakelists.txt') return 'cmake';
  if (fileName === 'makefile' || fileName.endsWith('.mk')) return 'makefile';
  const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : fileName;
  switch (ext) {
    case 'rs': return 'rust';
    case 'js': return 'javascript';
    case 'jsx': return 'javascriptreact';
    case 'ts': return 'typescript';
    case 'tsx': return 'typescriptreact';
    case 'html': return 'html';
    case 'css': return 'css';
    case 'json': return 'json';
    case 'md': return 'markdown';
    case 'toml': return 'toml';
    case 'c': return 'c';
    case 'cc':
    case 'cpp':
    case 'cxx':
    case 'c++':
    case 'h':
    case 'hh':
    case 'hpp':
    case 'hxx':
    case 'ipp':
    case 'inl': return 'cpp';
    case 'cmake':
    case 'cmakelists': return 'cmake';
    case 'makefile':
    case 'mk': return 'makefile';
    default: return 'plaintext';
  }
};

export const getMonacoLanguageFromExtension = (path) => {
  return getLanguageFromExtension(path);
};

export const getLanguageLabelFromExtension = (path) => {
  const labels = {
    javascriptreact: 'JavaScript React',
    typescriptreact: 'TypeScript React',
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    plaintext: 'Plain Text',
  };
  const language = getLanguageFromExtension(path);
  return labels[language] || language.toUpperCase();
};
