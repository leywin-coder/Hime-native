import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

const STATUS_LABELS = {
  A: 'Added', C: 'Copied', D: 'Deleted', M: 'Modified', R: 'Renamed', T: 'Type changed', U: 'Unmerged', '?': 'Untracked',
};

function statusSummary(status = '') {
  const index = status[0] || ' ';
  const worktree = status[1] || ' ';
  if (status === '??') return 'Untracked';
  const parts = [];
  if (index !== ' ') parts.push(`Staged ${STATUS_LABELS[index] || index}`);
  if (worktree !== ' ') parts.push(`Unstaged ${STATUS_LABELS[worktree] || worktree}`);
  return parts.join(' + ') || status.trim() || 'Modified';
}

function isStaged(status = '') {
  return status[0] && status[0] !== ' ' && status[0] !== '?';
}

async function optionalInvoke(command, args, onBackendNeeded) {
  try { return await invoke(command, args); }
  catch (error) { onBackendNeeded?.(`${command}: ${error}`); return null; }
}

function GitPanel({ files, diffText, onRefresh, onLoadDiff, onStageFile, onUnstageFile, onBackendNeeded }) {
  const [commitMessage, setCommitMessage] = useState('');
  const [branchName, setBranchName] = useState('');
  const [hunkRange, setHunkRange] = useState('');
  const [auxOutput, setAuxOutput] = useState('');

  const runAndShow = async (command, args = {}) => {
    const result = await optionalInvoke(command, args, onBackendNeeded);
    if (result != null) setAuxOutput(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    onRefresh?.();
  };

  return (
    <div className="side-panel-content">
      <h3>SOURCE CONTROL</h3>
      <div className="panel-row"><button onClick={onRefresh}>Refresh</button><button onClick={() => onLoadDiff(null)}>Full diff</button></div>
      <div className="panel-row"><input value={commitMessage} onChange={e => setCommitMessage(e.target.value)} placeholder="Commit message" /><button disabled={!commitMessage.trim()} onClick={() => runAndShow('git_commit', { message: commitMessage })}>Commit</button></div>
      <div className="panel-row"><input value={branchName} onChange={e => setBranchName(e.target.value)} placeholder="Branch name" /><button disabled={!branchName.trim()} onClick={() => runAndShow('git_checkout_branch', { branch: branchName })}>Switch</button><button disabled={!branchName.trim()} onClick={() => runAndShow('git_create_branch', { branch: branchName })}>Create</button></div>
      <div className="panel-row"><button onClick={() => runAndShow('git_branch_list')}>Branches</button><button onClick={() => runAndShow('git_log', { limit: 30 })}>History</button><button onClick={() => runAndShow('git_conflicts')}>Conflicts</button></div>
      <div className="panel-row"><input value={hunkRange} onChange={e => setHunkRange(e.target.value)} placeholder="Optional hunk/range, e.g. @@ -1,3 +1,4 @@" /></div>
      <div className="panel-list">
        {files.length === 0 && <div className="panel-empty">No changes or not a git repo. Commit, branch, hunk staging, blame, history, and conflicts are wired when backend commands exist.</div>}
        {files.map(file => (
          <div key={file.path} className={`panel-item ${file.status?.includes('U') ? 'conflict' : ''}`} onClick={() => onLoadDiff(file.path)}>
            <strong>{file.status || ' M'} · {file.path}</strong>
            <span>{statusSummary(file.status)}{file.status?.includes('U') ? ' · Conflict detected' : ''}</span>
            <div className="git-file-actions" onClick={(event) => event.stopPropagation()}>
              <button type="button" onClick={() => onStageFile(file.path)}>Stage</button>
              <button type="button" disabled={!isStaged(file.status)} onClick={() => onUnstageFile(file.path)}>Unstage</button>
              <button type="button" onClick={() => runAndShow('git_stage_hunk', { path: file.path, hunk: hunkRange })}>Stage hunk</button>
              <button type="button" onClick={() => runAndShow('git_unstage_hunk', { path: file.path, hunk: hunkRange })}>Unstage hunk</button>
              <button type="button" onClick={() => runAndShow('git_blame', { path: file.path })}>Blame</button>
              <button type="button" onClick={() => runAndShow('git_file_history', { path: file.path })}>History</button>
              {file.status?.includes('U') && <button type="button" onClick={() => runAndShow('git_conflict_info', { path: file.path })}>Resolve</button>}
            </div>
          </div>
        ))}
      </div>
      {auxOutput && <pre className="diff-preview">{auxOutput}</pre>}
      {diffText && <pre className="diff-preview">{diffText}</pre>}
    </div>
  );
}

export default GitPanel;
