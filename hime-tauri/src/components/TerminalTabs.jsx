import TerminalComponent from "./Terminal";

function TerminalTabs({ terminals, activeTerminalId, onActivate, onAdd, onClose }) {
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
      {terminals.map(term => (
        <TerminalComponent
          key={term.id}
          terminalId={term.id}
          title={term.title}
          active={term.id === activeTerminalId}
          onClose={() => onClose(term.id)}
        />
      ))}
    </>
  );
}

export default TerminalTabs;
