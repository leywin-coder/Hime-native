// src/keybindings.js
export const keybindings = [
  {
    category: 'File',
    shortcuts: [
      { keys: 'Ctrl+N', description: 'New File', implemented: true },
      { keys: 'Ctrl+Shift+N', description: 'New Folder', implemented: true },
      { keys: 'Ctrl+S', description: 'Save', implemented: true },
      { keys: 'Ctrl+Shift+S', description: 'Save As', implemented: false },
    ]
  },
  {
    category: 'Edit',
    shortcuts: [
      { keys: 'Ctrl+Z', description: 'Undo', implemented: true },
      { keys: 'Ctrl+Y', description: 'Redo', implemented: true },
      { keys: 'Ctrl+F', description: 'Find', implemented: true },
      { keys: 'Ctrl+H', description: 'Replace', implemented: true },
      { keys: 'Ctrl+/', description: 'Toggle Line Comment', implemented: true },
    ]
  },
  {
    category: 'View',
    shortcuts: [
      { keys: 'Ctrl+B', description: 'Toggle Sidebar', implemented: true },
      { keys: 'Ctrl+P', description: 'Search Files', implemented: true },
      { keys: 'Ctrl+`' , description: 'Toggle Terminal', implemented: false },
      { keys: 'Ctrl+Shift+P', description: 'Command Palette', implemented: false },
    ]
  },
  {
    category: 'Copilot',
    shortcuts: [
      { keys: 'Tab', description: 'Accept Inline Completion', implemented: true },
      { keys: 'Ctrl/Cmd+Right', description: 'Accept Next Inline Completion Word', implemented: true },
      { keys: 'Ctrl/Cmd+Down', description: 'Accept Next Inline Completion Line', implemented: true },
    ]
  },
  {
    category: 'Settings',
    shortcuts: [
      { keys: 'Ctrl+,', description: 'Open Settings', implemented: true },
      { keys: 'Ctrl+K Ctrl+S', description: 'Open Keyboard Shortcuts', implemented: true },
    ]
  }
];

export default keybindings;
