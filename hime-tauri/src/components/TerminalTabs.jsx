import TerminalComponent from "./Terminal";

function TerminalTabs({ terminals, activeTerminalId, onActivate, onAdd, onClose, onTerminalOutput, onTerminalInput }) {
  const activeTerminal = terminals.find(term => term.id === activeTerminalId) || terminals[0];

  return (
    <>
      <div className="terminal-tabs">
        {terminals.map(term => (
          <button key={term.id} className={term.id === activeTerminalId ? 'active' : ''} onClick={() => onActivate(term.id)}>
            {term.title}
          </button>
        ))}
        <button onClick={onAdd}>+</button>
      </div>
      {activeTerminal && (
        <TerminalComponent
          key={activeTerminal.id}
          terminalId={activeTerminal.id}
          title={activeTerminal.title}
          active
          onClose={() => onClose(activeTerminal.id)}
          onTerminalOutput={onTerminalOutput}
          onTerminalInput={onTerminalInput}
        />
      )}
    </>
  );
}

export default TerminalTabs;
