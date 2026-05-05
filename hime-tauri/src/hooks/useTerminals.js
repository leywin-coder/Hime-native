import { useState } from "react";

function createTerminalTitle(count) {
  return `Terminal ${count + 1}`;
}

export function useTerminals(initialTerminals = [{ id: 'default', title: 'Terminal 1' }]) {
  const [terminals, setTerminals] = useState(initialTerminals);
  const [activeTerminalId, setActiveTerminalId] = useState(initialTerminals[0]?.id || 'default');

  const addTerminal = () => {
    const id = `terminal-${Date.now()}`;
    setTerminals(prev => [...prev, { id, title: createTerminalTitle(prev.length) }]);
    setActiveTerminalId(id);
  };

  const closeTerminal = (id) => {
    if (terminals.length <= 1) return;
    setTerminals(prev => prev.filter(t => t.id !== id));
    if (activeTerminalId === id) {
      setActiveTerminalId(terminals.find(t => t.id !== id)?.id || 'default');
    }
  };

  return {
    terminals,
    activeTerminalId,
    setActiveTerminalId,
    addTerminal,
    closeTerminal,
  };
}
