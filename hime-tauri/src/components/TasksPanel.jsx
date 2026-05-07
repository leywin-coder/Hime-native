import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

async function optionalInvoke(command, args, setOutput) {
  try {
    const result = await invoke(command, args);
    setOutput(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    setOutput(`Backend command unavailable or failed: ${command}: ${error}`);
  }
}

function TasksPanel({ command, output, isRunning, detectedTasks, onCommandChange, onRunTask }) {
  const [workspaceConfig, setWorkspaceConfig] = useState('');
  const [envName, setEnvName] = useState('development');
  const [toolOutput, setToolOutput] = useState('');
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
      <div className="panel-section-header"><strong>Workspace trust / config / env</strong></div>
      <div className="panel-row"><button onClick={() => optionalInvoke('workspace_trust_status', {}, setToolOutput)}>Trust status</button><button onClick={() => optionalInvoke('set_workspace_trust', { trusted: true }, setToolOutput)}>Trust workspace</button><button onClick={() => optionalInvoke('load_workspace_env', { name: envName }, setToolOutput)}>Load env</button></div>
      <div className="panel-row"><input value={envName} onChange={e => setEnvName(e.target.value)} placeholder="Environment name" /></div>
      <textarea className="panel-textarea" value={workspaceConfig} onChange={e => setWorkspaceConfig(e.target.value)} placeholder=".hime workspace config JSON/YAML" />
      <div className="panel-row"><button onClick={() => optionalInvoke('load_hime_config', {}, setToolOutput)}>Load .hime</button><button onClick={() => optionalInvoke('save_hime_config', { content: workspaceConfig }, setToolOutput)}>Save .hime</button><button onClick={() => optionalInvoke('detect_tasks', {}, setToolOutput)}>Detect tasks</button></div>
      <div className="panel-section-header"><strong>Security audit / permissions / redaction</strong></div>
      <div className="panel-row"><button onClick={() => optionalInvoke('security_audit_log', {}, setToolOutput)}>Audit log</button><button onClick={() => optionalInvoke('security_permissions', {}, setToolOutput)}>Permissions</button><button onClick={() => optionalInvoke('redact_secrets_preview', { text: workspaceConfig }, setToolOutput)}>Preview redaction</button></div>
      <div className="panel-section-header"><strong>Packaging / release</strong></div>
      <div className="panel-row"><button onClick={() => optionalInvoke('app_about_info', {}, setToolOutput)}>About</button><button onClick={() => optionalInvoke('app_changelog', {}, setToolOutput)}>Changelog</button><button onClick={() => optionalInvoke('check_for_updates', {}, setToolOutput)}>Updates</button><button onClick={() => optionalInvoke('crash_report_status', {}, setToolOutput)}>Crash reports</button></div>
      {output && <pre className="task-output">Exit {output.code ?? 'unknown'}\n{output.stdout}{output.stderr}</pre>}
      {toolOutput && <pre className="task-output">{toolOutput}</pre>}
    </div>
  );
}

export default TasksPanel;
