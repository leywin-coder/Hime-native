import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

const DEBUG_COMMANDS = ['continue', 'pause', 'next', 'stepIn', 'stepOut', 'disconnect'];

function DebugPanel({ session, events, onStartDebug }) {
  const [watchExpression, setWatchExpression] = useState('');
  const [breakpointPath, setBreakpointPath] = useState('');
  const [breakpointLine, setBreakpointLine] = useState('');
  const [savedBreakpoints, setSavedBreakpoints] = useState(() => JSON.parse(window.localStorage.getItem('hime.debug.breakpoints') || '[]'));
  const [launchConfig, setLaunchConfig] = useState('{\n  "type": "lldb",\n  "request": "launch",\n  "program": ""\n}');
  const [debugOutput, setDebugOutput] = useState('Debugger UI is ready. DAP backend commands enable live data.');

  const send = async (command, args = {}) => {
    if (!session) return setDebugOutput(`Start a debug session before ${command}.`);
    try {
      const result = await invoke('send_debug_request', { sessionId: session, command, arguments: args });
      setDebugOutput(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    } catch (error) {
      setDebugOutput(`Backend needed or request failed: send_debug_request/${command}: ${error}`);
    }
  };

  const persistBreakpoints = (items) => {
    setSavedBreakpoints(items);
    window.localStorage.setItem('hime.debug.breakpoints', JSON.stringify(items));
  };

  const addBreakpoint = async () => {
    const bp = { path: breakpointPath.trim(), line: Number(breakpointLine) || 1, enabled: true };
    const next = [...savedBreakpoints.filter(item => !(item.path === bp.path && item.line === bp.line)), bp];
    persistBreakpoints(next);
    await send('setBreakpoints', { source: { path: bp.path }, breakpoints: next.filter(item => item.path === bp.path && item.enabled).map(item => ({ line: item.line })) });
  };

  return (
    <div className="side-panel-content">
      <h3>DEBUGGER / DAP</h3>
      <button onClick={onStartDebug}>{session ? 'Restart Debug Session' : 'Start Debug Session'}</button>
      <div className="debug-toolbar">{DEBUG_COMMANDS.map(command => <button key={command} disabled={!session} onClick={() => send(command)}>{command}</button>)}</div>
      <label className="panel-label">Launch configuration</label>
      <textarea className="panel-textarea" value={launchConfig} onChange={e => setLaunchConfig(e.target.value)} />
      <div className="panel-row"><input value={watchExpression} onChange={e => setWatchExpression(e.target.value)} placeholder="Watch expression" /><button disabled={!watchExpression.trim()} onClick={() => send('evaluate', { expression: watchExpression, context: 'watch' })}>Add watch</button></div>
      <div className="panel-row"><input value={breakpointPath} onChange={e => setBreakpointPath(e.target.value)} placeholder="Breakpoint file path" /><input value={breakpointLine} onChange={e => setBreakpointLine(e.target.value)} placeholder="Line" /><button disabled={!breakpointPath.trim()} onClick={addBreakpoint}>Save BP</button></div>
      <div className="debug-grid">
        <section><strong>Variables</strong><pre>{debugOutput}</pre></section>
        <section><strong>Call stack</strong><pre>{events.filter(e => e.event === 'stopped' || e.command === 'stackTrace').map(e => JSON.stringify(e)).join('\n') || 'Waiting for DAP stack frames.'}</pre></section>
        <section><strong>Breakpoints</strong><pre>{savedBreakpoints.map((bp, index) => `${bp.enabled ? '●' : '○'} ${bp.path}:${bp.line}`).join('\n') || 'No persisted breakpoints yet.'}</pre></section>
        <section><strong>Console</strong><pre>{events.map((event, index) => `${index + 1}: ${JSON.stringify(event)}`).join('\n')}</pre></section>
      </div>
    </div>
  );
}

export default DebugPanel;
