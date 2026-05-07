import { memo, useEffect, useMemo, useRef, useState } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import { getIconFromExtension } from "../utils/language";

function EditorArea({
  isDragOver,
  openFiles,
  activeTabIndex,
  showGitDiffEditor,
  gitOriginal,
  gitModified,
  gitDiffText,
  onFileDrop,
  onDragOverChange,
  onTabClick,
  onCloseTab,
  onEditorDidMount,
  welcome,
  activeFile,
  activeFileContent = '',
  projectRoot,
  outlineItems = [],
  recentlyClosedFiles = [],
  onReopenClosedFile,
  onQuickFix,
  onFindReferences,
  onRenameSymbol,
  onWorkspaceSymbols,
  previewMode,
  markdownHtml,
  imageSrc,
  inlineChat,
  onInlineChatPromptChange,
  onInlineChatSubmit,
  onInlineChatClose,
}) {
  const inlineChatInputRef = useRef(null);
  const [isSplit, setIsSplit] = useState(false);

  useEffect(() => {
    if (inlineChat?.isOpen) {
      setTimeout(() => inlineChatInputRef.current?.focus(), 0);
    }
  }, [inlineChat?.isOpen]);

  const editorOptions = useMemo(() => ({
    minimap: { enabled: false },
    fontSize: 14,
    fontFamily: '"JetBrains Mono", monospace',
    backgroundColor: '#2B2D30',
    automaticLayout: true,
    padding: { top: 10 },
    scrollbar: {
      vertical: 'visible',
      horizontal: 'visible',
      useShadows: false,
      verticalHasArrows: false,
      horizontalHasArrows: false,
      verticalScrollbarSize: 10,
      horizontalScrollbarSize: 10,
    },
  }), []);

  const breadcrumbs = useMemo(() => {
    const path = activeFile?.path || '';
    if (!path) return [];
    const relative = projectRoot && path.startsWith(projectRoot) ? path.slice(projectRoot.length).replace(/^[/\\]/, '') : path;
    return relative.split(/[\\/]/).filter(Boolean);
  }, [activeFile?.path, projectRoot]);

  return (
    <div
      className={`editor-area ${isDragOver ? 'drag-over' : ''}`}
      onDrop={(e) => {
        e.preventDefault();
        onDragOverChange(false);
        const path = e.dataTransfer.getData('text/plain');
        if (path) onFileDrop(path);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        onDragOverChange(true);
      }}
      onDragLeave={() => onDragOverChange(false)}
      onDragEnd={() => onDragOverChange(false)}
    >
      <div className="tab-bar">
        {openFiles.map((file, index) => (
          <div
            key={file.path}
            className={`tab ${index === activeTabIndex ? 'active' : ''}`}
            onClick={() => onTabClick(index)}
          >
            <span className="tab-name">{getIconFromExtension(file.path)} {file.path.split('/').pop()}</span>
            {file.isDirty && <span className="dirty-dot">●</span>}
            <span className="close-btn" onClick={(e) => { e.stopPropagation(); onCloseTab(index); }}>×</span>
          </div>
        ))}
        {openFiles.length === 0 && (
          <div style={{ padding: '8px 15px', fontSize: '12px', color: 'var(--disabled-text)' }}>
            No files open
          </div>
        )}
      </div>
      <div className="editor-workflow-bar">
        <div className="breadcrumbs" title={activeFile?.path || 'No active file'}>
          {breadcrumbs.length ? breadcrumbs.map((part, index) => <span key={`${part}-${index}`}>{part}</span>) : <span>No file selected</span>}
        </div>
        <div className="editor-mini-actions">
          <button onClick={onQuickFix} disabled={!activeFile}>Quick Fix</button>
          <button onClick={onFindReferences} disabled={!activeFile}>Refs</button>
          <button onClick={onRenameSymbol} disabled={!activeFile}>Rename</button>
          <button onClick={onWorkspaceSymbols}>Symbols</button>
          <button title="Toggle visual split editor" disabled={!activeFile} onClick={() => setIsSplit(value => !value)}>{isSplit ? 'Unsplit' : 'Split'}</button>
        </div>
      </div>
      {(outlineItems.length > 0 || recentlyClosedFiles.length > 0) && (
        <div className="editor-context-strip">
          {outlineItems.length > 0 && <span>Outline: {outlineItems.slice(0, 6).map(item => item.name || item.label || item.detail).filter(Boolean).join(' › ')}</span>}
          {recentlyClosedFiles.length > 0 && (
            <span className="recently-closed">Recently closed: {recentlyClosedFiles.slice(0, 3).map(path => <button key={path} onClick={() => onReopenClosedFile?.(path)}>{path.split('/').pop()}</button>)}</span>
          )}
        </div>
      )}
      <div className="editor-host">
        {showGitDiffEditor ? (
          <DiffEditor
            height="100%"
            theme="hime-darcula"
            original={gitOriginal}
            modified={gitModified || gitDiffText}
            language="diff"
            options={{ readOnly: true, automaticLayout: true }}
          />
        ) : previewMode === 'image' && activeFile ? (
          <div className="preview-pane image-preview"><img src={imageSrc} alt={activeFile.path} /></div>
        ) : previewMode === 'binary' && activeFile ? (
          <div className="preview-pane empty-preview"><h2>Binary file</h2><p>{activeFile.path} is not displayed as text.</p></div>
        ) : previewMode === 'markdown' && activeFile ? (
          <div className="preview-pane markdown-preview" dangerouslySetInnerHTML={{ __html: markdownHtml }} />
        ) : isSplit && activeFile ? (
          <div className="split-editor-host">
            <div className="split-editor-pane primary-pane">
              <div className="split-editor-title">Primary · {activeFile.path.split('/').pop()}</div>
              <Editor height="100%" theme="hime-darcula" onMount={onEditorDidMount} options={editorOptions} />
            </div>
            <div className="split-editor-pane secondary-pane">
              <div className="split-editor-title">Preview split · read-only</div>
              <Editor
                height="100%"
                theme="hime-darcula"
                path={`${activeFile.path}#split-preview`}
                defaultLanguage={activeFile.path.split('.').pop()}
                value={activeFileContent}
                options={{ ...editorOptions, readOnly: true, domReadOnly: true, glyphMargin: false }}
              />
            </div>
          </div>
        ) : openFiles.length === 0 && welcome ? (
          <Editor
            height="100%"
            theme="hime-darcula"
            onMount={onEditorDidMount}
            options={{ ...editorOptions, readOnly: true, domReadOnly: true }}
          />
        ) : (
          <Editor
            height="100%"
            theme="hime-darcula"
            onMount={onEditorDidMount}
            options={editorOptions}
          />
        )}
        {inlineChat?.isOpen && (
          <div className="inline-chat-popover" role="dialog" aria-label="Inline AI Chat">
            <div className="inline-chat-title">
              <span>💬 Inline AI Chat</span>
              <span className="inline-chat-shortcut">Ctrl+I</span>
            </div>
            <form
              className="inline-chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                onInlineChatSubmit();
              }}
            >
              <input
                ref={inlineChatInputRef}
                value={inlineChat.prompt}
                disabled={inlineChat.isRunning}
                placeholder="Ask AI to edit selection or insert at cursor..."
                onChange={(e) => onInlineChatPromptChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onInlineChatClose();
                  }
                }}
              />
              <button type="submit" disabled={inlineChat.isRunning || !inlineChat.prompt.trim()}>
                {inlineChat.isRunning ? 'Editing...' : 'Apply'}
              </button>
              <button type="button" onClick={onInlineChatClose} disabled={inlineChat.isRunning}>Cancel</button>
            </form>
            {inlineChat.error && <div className="inline-chat-error">{inlineChat.error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(EditorArea);
