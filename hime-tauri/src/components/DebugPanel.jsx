import { invoke } from "@tauri-apps/api/core";

function DebugPanel({ session, events, onStartDebug }) {
  return (
    <div className="side-panel-content">
      <h3>DEBUGGER / DAP</h3>
      <button onClick={onStartDebug}>{session ? 'Restart Debug Session' : 'Start Debug Session'}</button>
      {session && (
        <button onClick={() => invoke('send_debug_request', { sessionId: session, command: 'continue', arguments: {} }).catch(console.error)}>
          Continue
        </button>
      )}
      <div className="panel-list">
        {events.map((event, index) => <pre key={index} className="task-output">{JSON.stringify(event, null, 2)}</pre>)}
      </div>
    </div>
  );
}

export default DebugPanel;
