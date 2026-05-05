function TasksPanel({ command, output, isRunning, detectedTasks, onCommandChange, onRunTask }) {
  const quickTasks = detectedTasks.length
    ? detectedTasks
    : ['npm run build', 'npm run lint', 'cd src-tauri && cargo check', 'cargo test', 'npm test'];

  return (
    <div className="side-panel-content">
      <h3>TASKS</h3>
      <div className="panel-row">
        <input
          value={command}
          onChange={e => onCommandChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onRunTask(); }}
        />
        <button onClick={() => onRunTask()} disabled={isRunning}>{isRunning ? 'Running...' : 'Run'}</button>
      </div>
      <div className="quick-tasks">
        {quickTasks.map(cmd => (
          <button key={cmd} onClick={() => { onCommandChange(cmd); onRunTask(cmd); }}>{cmd}</button>
        ))}
      </div>
      {output && <pre className="task-output">Exit {output.code ?? 'unknown'}\n{output.stdout}{output.stderr}</pre>}
    </div>
  );
}

export default TasksPanel;
