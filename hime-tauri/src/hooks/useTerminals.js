import { useCallback, useState } from "react";

function createTerminalTitle(count) {
  return `Terminal ${count + 1}`;
}

export function useTerminals(initialTerminals = [{ id: 'default', title: 'Terminal 1' }]) {
  const [terminals, setTerminals] = useState(initialTerminals);
  const [activeTerminalId, setActiveTerminalId] = useState(initialTerminals[0]?.id || 'default');

  const addTerminal = useCallback(() => {
    const id = `terminal-${Date.now()}`;
    setTerminals(prev => [...prev, { id, title: createTerminalTitle(prev.length) }]);
    setActiveTerminalId(id);
  }, []);

  const closeTerminal = useCallback((id) => {
    setTerminals(prev => {
      if (prev.length <= 1) return prev;
      const next = prev.filter(t => t.id !== id);
      setActiveTerminalId(current => current === id ? next[0]?.id || 'default' : current);
      return next;
    });
  }, []);

  return {
    terminals,
    activeTerminalId,
    setActiveTerminalId,
    addTerminal,
    closeTerminal,
  };
}
